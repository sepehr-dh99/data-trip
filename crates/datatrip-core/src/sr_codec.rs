//! One compiled registry schema (Avro, Protobuf or JSON Schema) behind a common interface, and parsing of the
//! registry's HTTP replies (Confluent Schema Registry API; Apicurio through its `/apis/ccompat/v7` endpoint).
//! Pure code: the HTTP calls themselves live in `kafka_registry.rs`.

use crate::sr_avro::AvroSchema;
use crate::sr_jsonschema::JsonSchema;
use crate::sr_proto::ProtoSchema;
use crate::sr_wire::{self, DecodeError, Framing, Issue, Reader};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Avro,
    Protobuf,
    Json,
}

impl Format {
    /// `schemaType` of a registry reply (absent = Avro).
    pub fn from_schema_type(t: Option<&str>) -> Option<Format> {
        match t.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
            None | Some("") | Some("AVRO") => Some(Format::Avro),
            Some("PROTOBUF") => Some(Format::Protobuf),
            Some("JSON") => Some(Format::Json),
            _ => None,
        }
    }

    /// Wire key: "avro" | "protobuf" | "json".
    pub fn key(self) -> &'static str {
        match self {
            Format::Avro => "avro",
            Format::Protobuf => "protobuf",
            Format::Json => "json",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Format::Avro => "Avro",
            Format::Protobuf => "Protobuf",
            Format::Json => "JSON Schema",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Compiled {
    Avro(AvroSchema),
    Proto(ProtoSchema),
    Json(JsonSchema),
}

/// A decoded body: the JSON and, for Protobuf, the message type used.
#[derive(Debug, Clone, PartialEq)]
pub struct Decoded {
    pub json: Value,
    pub message_type: Option<String>,
}

/// What a Produce check found: problems, unchecked keywords, and the encoded size when valid.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Checked {
    pub issues: Vec<Issue>,
    pub notes: Vec<String>,
    pub encoded: Option<Vec<u8>>,
}

impl Compiled {
    /// `references` are (reference name, schema text) pairs, dependencies first. For Protobuf the name is the
    /// import path; Avro uses the texts' named types; JSON Schema ignores them (only local $refs are checked).
    pub fn compile(
        format: Format,
        text: &str,
        references: &[(String, String)],
    ) -> Result<Compiled, String> {
        match format {
            Format::Avro => {
                let texts: Vec<String> = references.iter().map(|(_, t)| t.clone()).collect();
                AvroSchema::parse(text, &texts).map(Compiled::Avro)
            }
            Format::Protobuf => ProtoSchema::parse(text, references).map(Compiled::Proto),
            Format::Json => JsonSchema::parse(text).map(Compiled::Json),
        }
    }

    pub fn format(&self) -> Format {
        match self {
            Compiled::Avro(_) => Format::Avro,
            Compiled::Proto(_) => Format::Protobuf,
            Compiled::Json(_) => Format::Json,
        }
    }

    /// Decodes the body that follows the framing.
    pub fn decode(&self, framing: Framing, body: &[u8]) -> Result<Decoded, DecodeError> {
        match self {
            Compiled::Avro(s) => Ok(Decoded {
                json: s.decode(body)?,
                message_type: None,
            }),
            Compiled::Json(_) => {
                let text = std::str::from_utf8(body).map_err(|e| DecodeError {
                    offset: e.valid_up_to(),
                    message: "the JSON body is not valid UTF-8".into(),
                })?;
                let json = serde_json::from_str::<Value>(text).map_err(|e| DecodeError {
                    offset: 0,
                    message: format!("the body is not JSON: {}", e),
                })?;
                Ok(Decoded {
                    json,
                    message_type: None,
                })
            }
            Compiled::Proto(p) => {
                // Apicurio writes the message name as a length-delimited `Ref { string name = 1; }` instead of
                // Confluent message indexes; try that first for Apicurio framing.
                if framing != Framing::Confluent {
                    if let Some((msg, rest)) = apicurio_ref(p, body) {
                        return Ok(Decoded {
                            json: p.decode(msg, rest)?,
                            message_type: Some(p.messages[msg].full_name.clone()),
                        });
                    }
                }
                let mut r = Reader::new(body);
                let indexes = sr_wire::read_message_indexes(&mut r)?;
                let msg = p.message_at(&indexes).ok_or_else(|| DecodeError {
                    offset: 0,
                    message: format!("message index {:?} is not in the schema", indexes),
                })?;
                let json = p.decode(msg, &body[r.pos()..]).map_err(|mut e| {
                    e.offset += r.pos();
                    e
                })?;
                Ok(Decoded {
                    json,
                    message_type: Some(p.messages[msg].full_name.clone()),
                })
            }
        }
    }

    /// Checks a value and, when it is valid, encodes the body (Protobuf: message indexes included).
    pub fn check(&self, value: &Value) -> Checked {
        match self {
            Compiled::Avro(s) => match s.encode(value) {
                Ok(b) => Checked {
                    notes: s.encoding_notes(value),
                    encoded: Some(b),
                    ..Checked::default()
                },
                Err(issues) => Checked {
                    issues,
                    ..Checked::default()
                },
            },
            Compiled::Proto(p) => {
                let Some(msg) = p.default_message() else {
                    return Checked {
                        issues: vec![Issue::new("", "the schema defines no message")],
                        ..Checked::default()
                    };
                };
                match p.encode(msg, value) {
                    Ok(b) => {
                        let mut out = Vec::new();
                        sr_wire::write_message_indexes(
                            &mut out,
                            &p.index_path(msg).unwrap_or_else(|| vec![0]),
                        );
                        out.extend_from_slice(&b);
                        Checked {
                            notes: vec![format!(
                                "encoded as {} (message index 0)",
                                p.messages[msg].full_name
                            )],
                            encoded: Some(out),
                            ..Checked::default()
                        }
                    }
                    Err(issues) => Checked {
                        issues,
                        ..Checked::default()
                    },
                }
            }
            Compiled::Json(s) => {
                let rep = s.validate(value);
                let encoded = rep.issues.is_empty().then(|| {
                    serde_json::to_string(value)
                        .unwrap_or_default()
                        .into_bytes()
                });
                Checked {
                    issues: rep.issues,
                    notes: rep.notes,
                    encoded,
                }
            }
        }
    }

    /// Confluent wire format: 0x00, the 4-byte id, then the body.
    pub fn encode_confluent(&self, id: i64, value: &Value) -> Result<Vec<u8>, Vec<Issue>> {
        let checked = self.check(value);
        match checked.encoded {
            Some(body) if checked.issues.is_empty() => {
                let mut out = sr_wire::confluent_prefix(id).ok_or_else(|| {
                    vec![Issue::new(
                        "",
                        format!("schema id {} does not fit the Confluent wire format", id),
                    )]
                })?;
                out.extend_from_slice(&body);
                Ok(out)
            }
            _ => Err(checked.issues),
        }
    }

    pub fn template(&self, now_ms: i64) -> Value {
        match self {
            Compiled::Avro(s) => s.template(now_ms),
            Compiled::Proto(p) => p
                .default_message()
                .map(|m| p.template(m, now_ms))
                .unwrap_or(Value::Null),
            Compiled::Json(s) => s.template(),
        }
    }

    /// The type the value is checked against (record / message full name, or the JSON Schema title).
    pub fn root_name(&self) -> String {
        match self {
            Compiled::Avro(s) => s.root_name(),
            Compiled::Proto(p) => p
                .default_message()
                .map(|m| p.messages[m].full_name.clone())
                .unwrap_or_default(),
            Compiled::Json(s) => s.title().unwrap_or_default(),
        }
    }
}

/// Apicurio `Ref` prefix: varint length, then a message whose field 1 is the message name.
fn apicurio_ref<'b>(p: &ProtoSchema, body: &'b [u8]) -> Option<(usize, &'b [u8])> {
    let mut r = Reader::new(body);
    let n = r.varint().ok()? as usize;
    let inner = r.take(n).ok()?;
    let mut ir = Reader::new(inner);
    if ir.byte().ok()? != 0x0a {
        return None;
    }
    let len = ir.varint().ok()? as usize;
    let name = std::str::from_utf8(ir.take(len).ok()?).ok()?;
    if !ir.at_end() {
        return None;
    }
    let msg = p.find_message(name)?;
    Some((msg, &body[r.pos()..]))
}

// ---------------------------------------------------------------------------------------------------------
// Registry replies
// ---------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SchemaRef {
    pub name: String,
    pub subject: String,
    pub version: i64,
}

/// A schema as the registry returns it (`/schemas/ids/{id}` or `/subjects/{s}/versions/{v}`).
#[derive(Debug, Clone, PartialEq)]
pub struct RegistrySchema {
    pub id: Option<i64>,
    pub format: Format,
    pub schema: String,
    pub references: Vec<SchemaRef>,
    pub subject: Option<String>,
    pub version: Option<i64>,
}

pub fn parse_schema(v: &Value) -> Result<RegistrySchema, String> {
    let schema = v
        .get("schema")
        .and_then(Value::as_str)
        .ok_or("the registry reply has no \"schema\"")?
        .to_string();
    let t = v.get("schemaType").and_then(Value::as_str);
    let format = Format::from_schema_type(t)
        .ok_or_else(|| format!("unsupported schema type \"{}\"", t.unwrap_or("")))?;
    let mut references = Vec::new();
    if let Some(Value::Array(refs)) = v.get("references") {
        for r in refs {
            let (Some(name), Some(subject), Some(version)) = (
                r.get("name").and_then(Value::as_str),
                r.get("subject").and_then(Value::as_str),
                r.get("version").and_then(Value::as_i64),
            ) else {
                return Err("the registry reply has an invalid reference".into());
            };
            references.push(SchemaRef {
                name: name.into(),
                subject: subject.into(),
                version,
            });
        }
    }
    Ok(RegistrySchema {
        id: v.get("id").and_then(Value::as_i64),
        format,
        schema,
        references,
        subject: v.get("subject").and_then(Value::as_str).map(str::to_string),
        version: v.get("version").and_then(Value::as_i64),
    })
}

pub fn parse_strings(v: &Value) -> Result<Vec<String>, String> {
    match v {
        Value::Array(a) => Ok(a
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect()),
        _ => Err("the registry reply is not a list".into()),
    }
}

pub fn parse_ints(v: &Value) -> Result<Vec<i64>, String> {
    match v {
        Value::Array(a) => Ok(a.iter().filter_map(Value::as_i64).collect()),
        _ => Err("the registry reply is not a list".into()),
    }
}

/// `{"compatibilityLevel": "BACKWARD"}` (Confluent) or `{"compatibility": …}`.
pub fn parse_compatibility(v: &Value) -> Option<String> {
    v.get("compatibilityLevel")
        .or_else(|| v.get("compatibility"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

/// `/schemas/ids/{id}/versions` → (subject, version) pairs.
pub fn parse_subject_versions(v: &Value) -> Vec<(String, i64)> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| {
                    Some((
                        x.get("subject")?.as_str()?.to_string(),
                        x.get("version")?.as_i64()?,
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Why a registry call failed, as the UI distinguishes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailKind {
    /// 401 / 403.
    Auth,
    /// The subject, version or id does not exist (Confluent error codes 404xx).
    NotFound,
    /// The URL answered, but not like a registry (HTML, or a 404 without a registry error body).
    NotRegistry,
    /// 5xx or another unexpected status.
    Server,
    Timeout,
    Unreachable,
    /// Bad configuration (URL, CA file, missing secret).
    Config,
}

impl FailKind {
    pub fn key(self) -> &'static str {
        match self {
            FailKind::Auth => "auth",
            FailKind::NotFound => "notFound",
            FailKind::NotRegistry => "notRegistry",
            FailKind::Server => "server",
            FailKind::Timeout => "timeout",
            FailKind::Unreachable => "unreachable",
            FailKind::Config => "config",
        }
    }
}

/// Turns an HTTP reply into JSON, or the kind of failure with a message.
pub fn classify(status: u16, content_type: &str, body: &[u8]) -> Result<Value, (FailKind, String)> {
    let json: Option<Value> = serde_json::from_slice::<Value>(body).ok();
    let html = content_type.contains("html")
        || body
            .iter()
            .find(|b| !b.is_ascii_whitespace())
            .is_some_and(|b| *b == b'<');
    let registry_message = json.as_ref().and_then(|j| {
        let code = j.get("error_code").and_then(Value::as_i64);
        let msg = j.get("message").and_then(Value::as_str);
        match (code, msg) {
            (Some(c), Some(m)) => Some((c, m.to_string())),
            (Some(c), None) => Some((c, String::new())),
            (None, Some(m)) => Some((i64::from(status) * 100, m.to_string())),
            (None, None) => None,
        }
    });
    match status {
        200..=299 => match json {
            Some(v) if !html => Ok(v),
            _ => Err((
                FailKind::NotRegistry,
                format!(
                    "The URL answered with {} ({}), not the registry API",
                    if html {
                        "an HTML page"
                    } else {
                        "something that is not JSON"
                    },
                    status
                ),
            )),
        },
        401 | 403 => Err((
            FailKind::Auth,
            format!(
                "{} {} — the registry rejected the credentials{}",
                status,
                if status == 401 {
                    "Unauthorized"
                } else {
                    "Forbidden"
                },
                registry_message
                    .map(|(_, m)| if m.is_empty() {
                        String::new()
                    } else {
                        format!(": {}", m)
                    })
                    .unwrap_or_default()
            ),
        )),
        404 => match registry_message {
            Some((code, m)) if (40400..40500).contains(&code) => Err((FailKind::NotFound, m)),
            _ => Err((
                FailKind::NotRegistry,
                format!(
                    "The URL answered with {} (404), not the registry API",
                    if html { "an HTML page" } else { "a page" }
                ),
            )),
        },
        _ => Err((
            FailKind::Server,
            match registry_message {
                Some((code, m)) => {
                    format!("The registry answered {} (error {}): {}", status, code, m)
                }
                None => format!("The registry answered HTTP {}", status),
            },
        )),
    }
}

/// Topic and role a subject belongs to under the default TopicNameStrategy ("orders-value" → orders, value).
pub fn subject_topic(subject: &str) -> Option<(&str, &str)> {
    if let Some(t) = subject.strip_suffix("-value") {
        return Some((t, "value"));
    }
    subject.strip_suffix("-key").map(|t| (t, "key"))
}

#[cfg(test)]
#[path = "sr_codec_tests.rs"]
mod tests;
