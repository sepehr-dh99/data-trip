//! Avro for schema-registry messages: schema parsing (records, enums, arrays, maps, unions, fixed, named types
//! with namespaces, references to types of other subjects), binary datum decoding to natural JSON and encoding
//! of natural JSON (Produce), with validation issues that carry JSON pointers.
//!
//! Natural JSON: unions carry no `{"type": value}` wrapper (a wrapper is still accepted when encoding), decimals
//! are strings with exactly `scale` decimals, date / time / timestamp logical types are ISO 8601 text, bytes and
//! fixed are base64, enums are their symbol, maps are objects.
//!
//! Pure code (std + serde_json): decoding checks every length against the bytes present and limits nesting and
//! item counts, so malformed input returns an error and never panics.

use crate::sr_wire::{
    self, base64_decode, base64_encode, DResult, DecimalError, Issue, Reader, TimeError, TimeUnit,
    MAX_DEPTH,
};
use serde_json::{Map, Number, Value};
use std::collections::HashMap;

/// Avro logical types this codec understands. Invalid ones are ignored, as the Avro spec requires.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Logical {
    Decimal { precision: u32, scale: u32 },
    Uuid,
    Date,
    TimeMillis,
    TimeMicros,
    Timestamp(TimeUnit),
    LocalTimestamp(TimeUnit),
    Duration,
}

impl Logical {
    fn name(&self) -> String {
        match self {
            Logical::Decimal { precision, scale } => format!("decimal({},{})", precision, scale),
            Logical::Uuid => "uuid".into(),
            Logical::Date => "date".into(),
            Logical::TimeMillis => "time-millis".into(),
            Logical::TimeMicros => "time-micros".into(),
            Logical::Timestamp(u) => format!("timestamp-{}", unit_suffix(*u)),
            Logical::LocalTimestamp(u) => format!("local-timestamp-{}", unit_suffix(*u)),
            Logical::Duration => "duration".into(),
        }
    }
}

fn unit_suffix(u: TimeUnit) -> &'static str {
    match u {
        TimeUnit::Millis => "millis",
        TimeUnit::Micros => "micros",
        TimeUnit::Nanos => "nanos",
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Schema {
    Null,
    Boolean,
    Int(Option<Logical>),
    Long(Option<Logical>),
    Float,
    Double,
    Bytes(Option<Logical>),
    String(Option<Logical>),
    Array(Box<Schema>),
    Map(Box<Schema>),
    Union(Vec<Schema>),
    /// A record, enum or fixed: index into `AvroSchema::named`.
    Named(usize),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Field {
    pub name: String,
    pub schema: Schema,
    pub default: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum NamedKind {
    Record {
        fields: Vec<Field>,
    },
    Enum {
        symbols: Vec<String>,
        default: Option<String>,
    },
    Fixed {
        size: usize,
        logical: Option<Logical>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct NamedType {
    pub fullname: String,
    pub kind: NamedKind,
}

impl NamedType {
    pub fn short_name(&self) -> &str {
        self.fullname.rsplit('.').next().unwrap_or(&self.fullname)
    }
}

/// A parsed schema: the root type plus every named type it (or a referenced schema) defines.
#[derive(Debug, Clone, PartialEq)]
pub struct AvroSchema {
    pub root: Schema,
    pub named: Vec<NamedType>,
}

const PRIMITIVES: [&str; 8] = [
    "null", "boolean", "int", "long", "float", "double", "bytes", "string",
];
/// Largest fixed size accepted (a schema is configuration, but keep allocations sane).
const MAX_FIXED: u64 = 1 << 20;

// ---------------------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------------------

struct Parser {
    named: Vec<NamedType>,
    names: HashMap<String, usize>,
}

fn non_empty_str<'v>(o: &'v Map<String, Value>, key: &str) -> Option<&'v str> {
    o.get(key).and_then(Value::as_str).filter(|s| !s.is_empty())
}

fn valid_name(n: &str) -> bool {
    let mut chars = n.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

impl Parser {
    fn lookup(&self, name: &str, ns: Option<&str>) -> Option<usize> {
        if !name.contains('.') {
            if let Some(ns) = ns.filter(|n| !n.is_empty()) {
                if let Some(i) = self.names.get(&format!("{}.{}", ns, name)) {
                    return Some(*i);
                }
            }
        }
        self.names.get(name).copied()
    }

    /// (fullname, namespace for nested definitions) of a named type.
    fn full_name(
        &self,
        o: &Map<String, Value>,
        ns: Option<&str>,
    ) -> Result<(String, Option<String>), String> {
        let name = non_empty_str(o, "name").ok_or("a named type needs a \"name\"")?;
        let (full, space) = if let Some(i) = name.rfind('.') {
            (name.to_string(), Some(name[..i].to_string()))
        } else {
            let space = match o.get("namespace") {
                Some(Value::String(s)) => Some(s.clone()).filter(|s| !s.is_empty()),
                Some(Value::Null) => None,
                Some(_) => return Err("\"namespace\" must be a string".into()),
                None => ns.map(str::to_string),
            };
            match &space {
                Some(s) => (format!("{}.{}", s, name), space.clone()),
                None => (name.to_string(), None),
            }
        };
        if !full.split('.').all(valid_name) {
            return Err(format!("\"{}\" is not a valid Avro name", full));
        }
        if self.names.contains_key(&full) {
            return Err(format!("the name \"{}\" is defined twice", full));
        }
        Ok((full, space))
    }

    fn register(&mut self, fullname: String, kind: NamedKind) -> usize {
        let i = self.named.len();
        self.names.insert(fullname.clone(), i);
        // Short-name aliases are not registered: references resolve through the namespace as the spec says.
        self.named.push(NamedType { fullname, kind });
        i
    }

    fn parse(&mut self, v: &Value, ns: Option<&str>, depth: usize) -> Result<Schema, String> {
        if depth > MAX_DEPTH {
            return Err("the schema is nested too deeply".into());
        }
        match v {
            Value::String(s) => self.parse_name(s, ns),
            Value::Array(branches) => {
                let mut out = Vec::with_capacity(branches.len());
                for b in branches {
                    let s = self.parse(b, ns, depth + 1)?;
                    if matches!(s, Schema::Union(_)) {
                        return Err("a union may not directly contain another union".into());
                    }
                    let dup = out.iter().any(|o: &Schema| match (o, &s) {
                        (Schema::Named(a), Schema::Named(b)) => a == b,
                        (Schema::Array(_), Schema::Array(_)) | (Schema::Map(_), Schema::Map(_)) => {
                            true
                        }
                        (a, b) => !matches!(a, Schema::Named(_)) && type_key(a) == type_key(b),
                    });
                    if dup {
                        return Err(format!(
                            "a union may not contain {} twice",
                            self.describe(&s)
                        ));
                    }
                    out.push(s);
                }
                if out.is_empty() {
                    return Err("a union needs at least one branch".into());
                }
                Ok(Schema::Union(out))
            }
            Value::Object(o) => self.parse_object(o, ns, depth),
            _ => Err(format!("{} is not a schema", v)),
        }
    }

    fn parse_name(&self, s: &str, ns: Option<&str>) -> Result<Schema, String> {
        Ok(match s {
            "null" => Schema::Null,
            "boolean" => Schema::Boolean,
            "int" => Schema::Int(None),
            "long" => Schema::Long(None),
            "float" => Schema::Float,
            "double" => Schema::Double,
            "bytes" => Schema::Bytes(None),
            "string" => Schema::String(None),
            _ => match self.lookup(s, ns) {
                Some(i) => Schema::Named(i),
                None => return Err(format!("unknown type \"{}\"", s)),
            },
        })
    }

    fn parse_object(
        &mut self,
        o: &Map<String, Value>,
        ns: Option<&str>,
        depth: usize,
    ) -> Result<Schema, String> {
        let ty = match o.get("type") {
            Some(Value::String(s)) => s.as_str(),
            // Lenient: {"type": {...}} / {"type": [...]} wraps a full schema.
            Some(inner @ (Value::Object(_) | Value::Array(_))) => {
                return self.parse(inner, ns, depth + 1)
            }
            _ => return Err("a schema object needs a \"type\"".into()),
        };
        let logical = non_empty_str(o, "logicalType");
        match ty {
            "record" | "error" => {
                let (full, space) = self.full_name(o, ns)?;
                let idx = self.register(full.clone(), NamedKind::Record { fields: Vec::new() });
                let list = o
                    .get("fields")
                    .and_then(Value::as_array)
                    .ok_or_else(|| format!("record {} needs a \"fields\" array", full))?;
                let mut fields: Vec<Field> = Vec::with_capacity(list.len());
                for f in list {
                    let fo = f
                        .as_object()
                        .ok_or_else(|| format!("a field of {} is not an object", full))?;
                    let name = non_empty_str(fo, "name")
                        .ok_or_else(|| format!("a field of {} has no name", full))?;
                    if !valid_name(name) {
                        return Err(format!("\"{}\" is not a valid field name", name));
                    }
                    if fields.iter().any(|x| x.name == name) {
                        return Err(format!("{} has two fields named \"{}\"", full, name));
                    }
                    let t = fo
                        .get("type")
                        .ok_or_else(|| format!("field \"{}\" of {} has no type", name, full))?;
                    let schema = self.parse(t, space.as_deref(), depth + 1)?;
                    fields.push(Field {
                        name: name.to_string(),
                        schema,
                        default: fo.get("default").cloned(),
                    });
                }
                self.named[idx].kind = NamedKind::Record { fields };
                Ok(Schema::Named(idx))
            }
            "enum" => {
                let (full, _) = self.full_name(o, ns)?;
                let list = o
                    .get("symbols")
                    .and_then(Value::as_array)
                    .ok_or_else(|| format!("enum {} needs a \"symbols\" array", full))?;
                let mut symbols: Vec<String> = Vec::with_capacity(list.len());
                for s in list {
                    let s = s
                        .as_str()
                        .filter(|s| valid_name(s))
                        .ok_or_else(|| format!("enum {} has an invalid symbol {}", full, s))?;
                    if symbols.iter().any(|x| x == s) {
                        return Err(format!("enum {} repeats the symbol {}", full, s));
                    }
                    symbols.push(s.to_string());
                }
                let default = o.get("default").and_then(Value::as_str).map(str::to_string);
                Ok(Schema::Named(
                    self.register(full, NamedKind::Enum { symbols, default }),
                ))
            }
            "fixed" => {
                let (full, _) = self.full_name(o, ns)?;
                let size = o
                    .get("size")
                    .and_then(Value::as_u64)
                    .filter(|s| *s <= MAX_FIXED)
                    .ok_or_else(|| format!("fixed {} needs a \"size\"", full))?
                    as usize;
                let logical = match logical {
                    Some("decimal") => decimal_of(o).filter(|l| match l {
                        Logical::Decimal { precision, .. } => {
                            *precision <= sr_wire::fixed_decimal_max_precision(size)
                        }
                        _ => false,
                    }),
                    Some("duration") if size == 12 => Some(Logical::Duration),
                    Some("uuid") if size == 16 => Some(Logical::Uuid),
                    _ => None,
                };
                Ok(Schema::Named(
                    self.register(full, NamedKind::Fixed { size, logical }),
                ))
            }
            "array" => {
                let items = o.get("items").ok_or("an array schema needs \"items\"")?;
                Ok(Schema::Array(Box::new(self.parse(items, ns, depth + 1)?)))
            }
            "map" => {
                let values = o.get("values").ok_or("a map schema needs \"values\"")?;
                Ok(Schema::Map(Box::new(self.parse(values, ns, depth + 1)?)))
            }
            "int" => Ok(Schema::Int(match logical {
                Some("date") => Some(Logical::Date),
                Some("time-millis") => Some(Logical::TimeMillis),
                _ => None,
            })),
            "long" => Ok(Schema::Long(match logical {
                Some("time-micros") => Some(Logical::TimeMicros),
                Some("timestamp-millis") => Some(Logical::Timestamp(TimeUnit::Millis)),
                Some("timestamp-micros") => Some(Logical::Timestamp(TimeUnit::Micros)),
                Some("timestamp-nanos") => Some(Logical::Timestamp(TimeUnit::Nanos)),
                Some("local-timestamp-millis") => Some(Logical::LocalTimestamp(TimeUnit::Millis)),
                Some("local-timestamp-micros") => Some(Logical::LocalTimestamp(TimeUnit::Micros)),
                Some("local-timestamp-nanos") => Some(Logical::LocalTimestamp(TimeUnit::Nanos)),
                _ => None,
            })),
            "bytes" => Ok(Schema::Bytes(match logical {
                Some("decimal") => decimal_of(o),
                _ => None,
            })),
            "string" => Ok(Schema::String(match logical {
                Some("uuid") => Some(Logical::Uuid),
                _ => None,
            })),
            other if PRIMITIVES.contains(&other) => self.parse_name(other, ns),
            // {"type": "pay.events.Currency"}: a reference written as an object.
            other => self.parse_name(other, ns),
        }
    }

    fn describe(&self, s: &Schema) -> String {
        describe_with(&self.named, s)
    }
}

/// A key identifying primitive types for duplicate-branch checks.
fn type_key(s: &Schema) -> &'static str {
    match s {
        Schema::Null => "null",
        Schema::Boolean => "boolean",
        Schema::Int(_) => "int",
        Schema::Long(_) => "long",
        Schema::Float => "float",
        Schema::Double => "double",
        Schema::Bytes(_) => "bytes",
        Schema::String(_) => "string",
        Schema::Array(_) => "array",
        Schema::Map(_) => "map",
        Schema::Union(_) => "union",
        Schema::Named(_) => "named",
    }
}

fn decimal_of(o: &Map<String, Value>) -> Option<Logical> {
    let precision = o.get("precision").and_then(Value::as_u64)?;
    let scale = match o.get("scale") {
        None => 0,
        Some(v) => v.as_u64()?,
    };
    if precision == 0 || scale > precision || precision > 1000 {
        return None;
    }
    Some(Logical::Decimal {
        precision: precision as u32,
        scale: scale as u32,
    })
}

fn describe_with(named: &[NamedType], s: &Schema) -> String {
    let with = |base: &str, l: &Option<Logical>| match l {
        Some(l) => l.name(),
        None => base.to_string(),
    };
    match s {
        Schema::Null => "null".into(),
        Schema::Boolean => "boolean".into(),
        Schema::Int(l) => with("int", l),
        Schema::Long(l) => with("long", l),
        Schema::Float => "float".into(),
        Schema::Double => "double".into(),
        Schema::Bytes(l) => with("bytes", l),
        Schema::String(l) => with("string", l),
        Schema::Array(i) => format!("array of {}", describe_with(named, i)),
        Schema::Map(v) => format!("map of {}", describe_with(named, v)),
        Schema::Union(b) => b
            .iter()
            .map(|x| describe_with(named, x))
            .collect::<Vec<_>>()
            .join(" or "),
        Schema::Named(i) => match named.get(*i) {
            Some(n) => match &n.kind {
                NamedKind::Record { .. } => format!("{} record", n.short_name()),
                NamedKind::Enum { .. } => format!("{} enum", n.short_name()),
                NamedKind::Fixed {
                    logical: Some(l), ..
                } => l.name(),
                NamedKind::Fixed { size, .. } => format!("fixed({})", size),
            },
            None => "?".into(),
        },
    }
}

impl AvroSchema {
    /// Parses `main`; `references` are the schemas of referenced subjects (dependencies first), whose named
    /// types `main` may use.
    pub fn parse(main: &str, references: &[String]) -> Result<AvroSchema, String> {
        let mut p = Parser {
            named: Vec::new(),
            names: HashMap::new(),
        };
        for r in references {
            let v: Value = serde_json::from_str::<Value>(r)
                .map_err(|e| format!("a referenced schema is not JSON: {}", e))?;
            p.parse(&v, None, 0)?;
        }
        let v: Value = serde_json::from_str::<Value>(main)
            .map_err(|e| format!("the schema is not JSON: {}", e))?;
        let root = p.parse(&v, None, 0)?;
        Ok(AvroSchema {
            root,
            named: p.named,
        })
    }

    pub fn describe(&self, s: &Schema) -> String {
        describe_with(&self.named, s)
    }

    /// Name of the root type ("pay.events.PaymentConfirmed", or "string").
    pub fn root_name(&self) -> String {
        match &self.root {
            Schema::Named(i) => self.named[*i].fullname.clone(),
            s => self.describe(s),
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // Decoding
    // -----------------------------------------------------------------------------------------------------

    /// Decodes one datum that must use every byte of `body`.
    pub fn decode(&self, body: &[u8]) -> DResult<Value> {
        let mut r = Reader::new(body);
        let v = self.read(&self.root, &mut r, 0)?;
        if !r.at_end() {
            return r.fail(format!("{} unused bytes after the value", r.remaining()));
        }
        Ok(v)
    }

    fn read(&self, s: &Schema, r: &mut Reader<'_>, depth: usize) -> DResult<Value> {
        if depth > MAX_DEPTH {
            return r.fail("data nested too deeply");
        }
        match s {
            Schema::Null => Ok(Value::Null),
            Schema::Boolean => match r.byte()? {
                0 => Ok(Value::Bool(false)),
                1 => Ok(Value::Bool(true)),
                b => r.fail(format!("invalid boolean byte 0x{:02x}", b)),
            },
            Schema::Int(l) => {
                let v = r.zigzag()?;
                if v < i64::from(i32::MIN) || v > i64::from(i32::MAX) {
                    return r.fail("int value out of range");
                }
                let text = match l {
                    Some(Logical::Date) => sr_wire::format_date(v),
                    Some(Logical::TimeMillis) => sr_wire::format_time(v, TimeUnit::Millis),
                    _ => None,
                };
                Ok(text.map(Value::String).unwrap_or_else(|| Value::from(v)))
            }
            Schema::Long(l) => {
                let v = r.zigzag()?;
                let text = match l {
                    Some(Logical::TimeMicros) => sr_wire::format_time(v, TimeUnit::Micros),
                    Some(Logical::Timestamp(u)) => sr_wire::format_timestamp(v, *u, true),
                    Some(Logical::LocalTimestamp(u)) => sr_wire::format_timestamp(v, *u, false),
                    _ => None,
                };
                Ok(text.map(Value::String).unwrap_or_else(|| Value::from(v)))
            }
            Schema::Float => {
                let f = f32::from_bits(r.fixed32()?);
                Ok(float_value(f64::from(f), Some(f)))
            }
            Schema::Double => Ok(float_value(f64::from_bits(r.fixed64()?), None)),
            Schema::Bytes(l) => {
                let b = read_len_bytes(r)?;
                Ok(match l {
                    Some(Logical::Decimal { scale, .. }) => {
                        Value::String(sr_wire::decimal_text(b, *scale))
                    }
                    _ => Value::String(base64_encode(b)),
                })
            }
            Schema::String(_) => {
                let b = read_len_bytes(r)?;
                match std::str::from_utf8(b) {
                    Ok(t) => Ok(Value::String(t.to_string())),
                    Err(_) => r.fail("string is not valid UTF-8"),
                }
            }
            Schema::Array(items) => {
                let mut out = Vec::new();
                self.read_blocks(r, |me, r| {
                    out.push(me.read(items, r, depth + 1)?);
                    Ok(())
                })?;
                Ok(Value::Array(out))
            }
            Schema::Map(values) => {
                let mut out = Map::new();
                self.read_blocks(r, |me, r| {
                    let k = read_len_bytes(r)?;
                    let k = match std::str::from_utf8(k) {
                        Ok(k) => k.to_string(),
                        Err(_) => return r.fail("map key is not valid UTF-8"),
                    };
                    let v = me.read(values, r, depth + 1)?;
                    out.insert(k, v);
                    Ok(())
                })?;
                Ok(Value::Object(out))
            }
            Schema::Union(branches) => {
                let i = r.zigzag()?;
                match usize::try_from(i).ok().and_then(|i| branches.get(i)) {
                    Some(b) => self.read(b, r, depth + 1),
                    None => r.fail(format!(
                        "union branch {} does not exist ({} branches)",
                        i,
                        branches.len()
                    )),
                }
            }
            Schema::Named(i) => {
                let Some(n) = self.named.get(*i) else {
                    return r.fail("unknown named type");
                };
                match &n.kind {
                    NamedKind::Record { fields } => {
                        let mut out = Map::new();
                        for f in fields {
                            let v = self.read(&f.schema, r, depth + 1)?;
                            out.insert(f.name.clone(), v);
                        }
                        Ok(Value::Object(out))
                    }
                    NamedKind::Enum { symbols, .. } => {
                        let i = r.zigzag()?;
                        match usize::try_from(i).ok().and_then(|i| symbols.get(i)) {
                            Some(s) => Ok(Value::String(s.clone())),
                            None => r.fail(format!(
                                "enum index {} is out of range for {}",
                                i,
                                n.short_name()
                            )),
                        }
                    }
                    NamedKind::Fixed { size, logical } => {
                        let b = r.take(*size)?;
                        Ok(match logical {
                            Some(Logical::Decimal { scale, .. }) => {
                                Value::String(sr_wire::decimal_text(b, *scale))
                            }
                            Some(Logical::Duration) => {
                                let u = |o: usize| {
                                    Value::from(u64::from(u32::from_le_bytes([
                                        b[o],
                                        b[o + 1],
                                        b[o + 2],
                                        b[o + 3],
                                    ])))
                                };
                                let mut m = Map::new();
                                m.insert("months".into(), u(0));
                                m.insert("days".into(), u(4));
                                m.insert("milliseconds".into(), u(8));
                                Value::Object(m)
                            }
                            Some(Logical::Uuid) => Value::String(uuid_text(b)),
                            _ => Value::String(base64_encode(b)),
                        })
                    }
                }
            }
        }
    }

    /// Array / map blocks: a count (negative = followed by the block's byte size), items, until a 0 count.
    fn read_blocks<'a>(
        &self,
        r: &mut Reader<'a>,
        mut item: impl FnMut(&Self, &mut Reader<'a>) -> DResult<()>,
    ) -> DResult<()> {
        loop {
            let mut n = r.zigzag()?;
            if n == 0 {
                return Ok(());
            }
            if n < 0 {
                if n == i64::MIN {
                    return r.fail("invalid block count");
                }
                n = -n;
                let size = r.zigzag()?;
                if size < 0 || size as u64 > r.remaining() as u64 {
                    return r.fail(format!("invalid block size {}", size));
                }
            }
            r.count_items(n as u64)?;
            for _ in 0..n {
                item(self, r)?;
            }
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // Encoding (validation included)
    // -----------------------------------------------------------------------------------------------------

    /// Encodes natural JSON; every problem is reported with its JSON pointer.
    pub fn encode(&self, value: &Value) -> Result<Vec<u8>, Vec<Issue>> {
        let mut out = Vec::new();
        let mut issues = Vec::new();
        self.write(&self.root, value, "", &mut out, &mut issues, 0);
        if issues.is_empty() {
            Ok(out)
        } else {
            Err(issues)
        }
    }

    fn write(
        &self,
        s: &Schema,
        v: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        if depth > MAX_DEPTH {
            issues.push(Issue::new(ptr, "the value is nested too deeply"));
            return;
        }
        let mut bad = |msg: String| issues.push(Issue::new(ptr, labelled(ptr, &msg)));
        match s {
            Schema::Null => {
                if !v.is_null() {
                    bad(format!("expected null, got {}", kind_of(v)));
                }
            }
            Schema::Boolean => match v {
                Value::Bool(b) => out.push(u8::from(*b)),
                _ => bad(format!("expected true or false, got {}", kind_of(v))),
            },
            Schema::Int(l) => match int_input(v, l, i64::from(i32::MIN), i64::from(i32::MAX)) {
                Ok(n) => sr_wire::write_zigzag(out, n),
                Err(m) => bad(m),
            },
            Schema::Long(l) => match int_input(v, l, i64::MIN, i64::MAX) {
                Ok(n) => sr_wire::write_zigzag(out, n),
                Err(m) => bad(m),
            },
            Schema::Float => match float_input(v) {
                Some(f) => out.extend_from_slice(&(f as f32).to_bits().to_le_bytes()),
                None => bad(format!("expected a number, got {}", kind_of(v))),
            },
            Schema::Double => match float_input(v) {
                Some(f) => out.extend_from_slice(&f.to_bits().to_le_bytes()),
                None => bad(format!("expected a number, got {}", kind_of(v))),
            },
            Schema::Bytes(l) => match bytes_input(v, l, None) {
                Ok(b) => write_len_bytes(out, &b),
                Err(m) => bad(m),
            },
            Schema::String(l) => match v {
                Value::String(t) => {
                    if *l == Some(Logical::Uuid) && !looks_like_uuid(t) {
                        bad(format!("\"{}\" is not a UUID", t));
                    } else {
                        write_len_bytes(out, t.as_bytes());
                    }
                }
                _ => bad(format!("expected a string, got {}", kind_of(v))),
            },
            Schema::Array(items) => match v {
                Value::Array(a) => {
                    if !a.is_empty() {
                        sr_wire::write_zigzag(out, a.len() as i64);
                        for (i, x) in a.iter().enumerate() {
                            let p = sr_wire::ptr_index(ptr, i);
                            self.write(items, x, &p, out, issues, depth + 1);
                        }
                    }
                    out.push(0);
                }
                _ => bad(format!("expected an array, got {}", kind_of(v))),
            },
            Schema::Map(values) => match v {
                Value::Object(m) => {
                    if !m.is_empty() {
                        sr_wire::write_zigzag(out, m.len() as i64);
                        for (k, x) in m.iter() {
                            write_len_bytes(out, k.as_bytes());
                            let p = sr_wire::ptr_push(ptr, k);
                            self.write(values, x, &p, out, issues, depth + 1);
                        }
                    }
                    out.push(0);
                }
                _ => bad(format!("expected an object (map), got {}", kind_of(v))),
            },
            Schema::Union(branches) => self.write_union(branches, v, ptr, out, issues, depth),
            Schema::Named(i) => self.write_named(*i, v, ptr, out, issues, depth),
        }
    }

    /// The branch for a natural JSON value: the first one that takes it without problems; otherwise a
    /// `{"<branch type>": value}` wrapper (Avro JSON encoding) naming a branch.
    fn write_union(
        &self,
        branches: &[Schema],
        v: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        for (i, b) in branches.iter().enumerate() {
            let mut tmp = Vec::new();
            let mut errs = Vec::new();
            self.write(b, v, ptr, &mut tmp, &mut errs, depth + 1);
            if errs.is_empty() {
                sr_wire::write_zigzag(out, i as i64);
                out.extend_from_slice(&tmp);
                return;
            }
        }
        if let Value::Object(m) = v {
            if m.len() == 1 {
                let (k, inner) = m.iter().next().expect("one entry");
                if let Some(i) = branches.iter().position(|b| self.branch_name_matches(b, k)) {
                    sr_wire::write_zigzag(out, i as i64);
                    let p = sr_wire::ptr_push(ptr, k);
                    self.write(&branches[i], inner, &p, out, issues, depth + 1);
                    return;
                }
            }
        }
        // One non-null branch: report its specific problem (more helpful than "one of").
        let non_null: Vec<&Schema> = branches.iter().filter(|b| **b != Schema::Null).collect();
        if non_null.len() == 1 && !v.is_null() {
            self.write(non_null[0], v, ptr, &mut Vec::new(), issues, depth + 1);
            return;
        }
        let names: Vec<String> = branches.iter().map(|b| self.describe(b)).collect();
        issues.push(Issue::new(
            ptr,
            labelled(
                ptr,
                &format!("expected {}, got {}", names.join(" or "), kind_of(v)),
            ),
        ));
    }

    fn branch_name_matches(&self, b: &Schema, k: &str) -> bool {
        match b {
            Schema::Named(i) => self
                .named
                .get(*i)
                .is_some_and(|n| n.fullname == k || n.short_name() == k),
            other => type_key(other) == k,
        }
    }

    fn write_named(
        &self,
        i: usize,
        v: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        let Some(n) = self.named.get(i) else {
            issues.push(Issue::new(ptr, "unknown named type"));
            return;
        };
        match &n.kind {
            NamedKind::Record { fields } => {
                let Value::Object(m) = v else {
                    issues.push(Issue::new(
                        ptr,
                        labelled(
                            ptr,
                            &format!(
                                "expected an object ({}), got {}",
                                n.short_name(),
                                kind_of(v)
                            ),
                        ),
                    ));
                    return;
                };
                for f in fields {
                    let p = sr_wire::ptr_push(ptr, &f.name);
                    match (m.get(&f.name), &f.default) {
                        (Some(x), _) => self.write(&f.schema, x, &p, out, issues, depth + 1),
                        (None, Some(d)) => self.write_default(&f.schema, d, &p, out, issues, depth),
                        (None, None) => issues.push(Issue::new(
                            ptr,
                            format!(
                                "{} is required ({}, no default)",
                                f.name,
                                self.describe(&f.schema)
                            ),
                        )),
                    }
                }
                for k in m.keys() {
                    if !fields.iter().any(|f| &f.name == k) {
                        issues.push(Issue::new(
                            &sr_wire::ptr_push(ptr, k),
                            format!("{} is not a field of {}", k, n.short_name()),
                        ));
                    }
                }
            }
            NamedKind::Enum { symbols, .. } => match v.as_str() {
                Some(s) => match symbols.iter().position(|x| x == s) {
                    Some(i) => sr_wire::write_zigzag(out, i as i64),
                    None => issues.push(Issue::new(
                        ptr,
                        labelled(
                            ptr,
                            &format!("\"{}\" is not one of {}", s, symbols.join(", ")),
                        ),
                    )),
                },
                None => issues.push(Issue::new(
                    ptr,
                    labelled(
                        ptr,
                        &format!("expected one of {}, got {}", symbols.join(", "), kind_of(v)),
                    ),
                )),
            },
            NamedKind::Fixed { size, logical } => {
                let r = match logical {
                    Some(Logical::Duration) => duration_input(v),
                    Some(Logical::Uuid) => match v.as_str().and_then(uuid_bytes) {
                        Some(b) => Ok(b),
                        None => Err(format!("expected a UUID string, got {}", kind_of(v))),
                    },
                    _ => bytes_input(v, logical, Some(*size)),
                };
                match r {
                    Ok(b) if b.len() == *size => out.extend_from_slice(&b),
                    Ok(b) => issues.push(Issue::new(
                        ptr,
                        labelled(
                            ptr,
                            &format!(
                                "{} takes exactly {} bytes, got {}",
                                n.short_name(),
                                size,
                                b.len()
                            ),
                        ),
                    )),
                    Err(m) => issues.push(Issue::new(ptr, labelled(ptr, &m))),
                }
            }
        }
    }

    /// Field defaults use the Avro JSON encoding: for a union, the first branch.
    fn write_default(
        &self,
        s: &Schema,
        d: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        if let Schema::Union(b) = s {
            let mut tmp = Vec::new();
            let mut errs = Vec::new();
            self.write(&b[0], d, ptr, &mut tmp, &mut errs, depth + 1);
            if errs.is_empty() {
                out.push(0);
                out.extend_from_slice(&tmp);
                return;
            }
        }
        let mut errs = Vec::new();
        self.write(s, d, ptr, out, &mut errs, depth + 1);
        if !errs.is_empty() {
            issues.push(Issue::new(
                ptr,
                format!(
                    "{}: the schema's default does not match its type",
                    sr_wire::ptr_leaf(ptr)
                ),
            ));
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // Template and notes (Produce dialog)
    // -----------------------------------------------------------------------------------------------------

    /// A value of the root type with every field filled in: defaults where the schema has them, otherwise an
    /// empty value of the field's type (timestamps: `now_ms`).
    pub fn template(&self, now_ms: i64) -> Value {
        self.tpl(&self.root, now_ms, 0)
    }

    fn tpl(&self, s: &Schema, now_ms: i64, depth: usize) -> Value {
        if depth > 12 {
            return Value::Null;
        }
        let now_secs = now_ms.div_euclid(1000);
        match s {
            Schema::Null => Value::Null,
            Schema::Boolean => Value::Bool(false),
            Schema::Int(Some(Logical::Date)) => sr_wire::format_date(now_secs.div_euclid(86_400))
                .map(Value::String)
                .unwrap_or(Value::Null),
            Schema::Int(Some(Logical::TimeMillis)) | Schema::Long(Some(Logical::TimeMicros)) => {
                Value::String("00:00:00".into())
            }
            Schema::Long(Some(Logical::Timestamp(_))) => seconds_text(now_secs, true),
            Schema::Long(Some(Logical::LocalTimestamp(_))) => seconds_text(now_secs, false),
            Schema::Int(_) | Schema::Long(_) => Value::from(0i64),
            Schema::Float | Schema::Double => Value::Number(Number::from_f64(0.0).expect("finite")),
            Schema::Bytes(Some(Logical::Decimal { scale, .. })) => decimal_zero(*scale),
            Schema::Bytes(_) => Value::String(String::new()),
            Schema::String(Some(Logical::Uuid)) => {
                Value::String("00000000-0000-0000-0000-000000000000".into())
            }
            Schema::String(_) => Value::String(String::new()),
            Schema::Array(_) => Value::Array(Vec::new()),
            Schema::Map(_) => Value::Object(Map::new()),
            Schema::Union(b) => b
                .iter()
                .find(|x| **x == Schema::Null)
                .or(b.first())
                .map(|x| self.tpl(x, now_ms, depth + 1))
                .unwrap_or(Value::Null),
            Schema::Named(i) => match self.named.get(*i).map(|n| &n.kind) {
                Some(NamedKind::Record { fields }) => {
                    let mut m = Map::new();
                    for f in fields {
                        let v = match &f.default {
                            Some(d) => self.natural_default(&f.schema, d),
                            None => self.tpl(&f.schema, now_ms, depth + 1),
                        };
                        m.insert(f.name.clone(), v);
                    }
                    Value::Object(m)
                }
                Some(NamedKind::Enum { symbols, default }) => Value::String(
                    default
                        .clone()
                        .or_else(|| symbols.first().cloned())
                        .unwrap_or_default(),
                ),
                Some(NamedKind::Fixed {
                    logical: Some(Logical::Decimal { scale, .. }),
                    ..
                }) => decimal_zero(*scale),
                Some(NamedKind::Fixed {
                    logical: Some(Logical::Duration),
                    ..
                }) => {
                    let mut m = Map::new();
                    for k in ["months", "days", "milliseconds"] {
                        m.insert(k.into(), Value::from(0i64));
                    }
                    Value::Object(m)
                }
                Some(NamedKind::Fixed {
                    logical: Some(Logical::Uuid),
                    ..
                }) => Value::String("00000000-0000-0000-0000-000000000000".into()),
                Some(NamedKind::Fixed { size, .. }) => {
                    Value::String(base64_encode(&vec![0; *size]))
                }
                None => Value::Null,
            },
        }
    }

    /// A default (Avro JSON encoding) as natural JSON: decode what it encodes to.
    fn natural_default(&self, s: &Schema, d: &Value) -> Value {
        let mut out = Vec::new();
        let mut errs = Vec::new();
        self.write_default(s, d, "", &mut out, &mut errs, 0);
        if !errs.is_empty() {
            return d.clone();
        }
        let mut r = Reader::new(&out);
        self.read(s, &mut r, 0).unwrap_or_else(|_| d.clone())
    }

    /// Short notes on how the top-level fields of `value` are encoded (logical types, union branches).
    pub fn encoding_notes(&self, value: &Value) -> Vec<String> {
        let mut notes = Vec::new();
        let (Schema::Named(i), Value::Object(m)) = (&self.root, value) else {
            return notes;
        };
        let Some(NamedKind::Record { fields }) = self.named.get(*i).map(|n| &n.kind) else {
            return notes;
        };
        for f in fields {
            let logical = match &f.schema {
                Schema::Int(Some(l)) | Schema::Long(Some(l)) | Schema::Bytes(Some(l)) => {
                    Some(l.name())
                }
                Schema::Named(j) => match self.named.get(*j).map(|n| &n.kind) {
                    Some(NamedKind::Fixed {
                        logical: Some(l), ..
                    }) => Some(l.name()),
                    _ => None,
                },
                _ => None,
            };
            if let (Some(l), Some(_)) = (logical, m.get(&f.name)) {
                notes.push(format!("“{}” is encoded as {}", f.name, l));
            }
            if let (Schema::Union(b), Some(v)) = (&f.schema, m.get(&f.name)) {
                if v.is_null() && b.contains(&Schema::Null) {
                    notes.push(format!("null picks the null branch of {}", f.name));
                }
            }
        }
        notes
    }
}

/// "2026-12-08T14:20:00Z" (whole seconds) for the template.
fn seconds_text(secs: i64, utc: bool) -> Value {
    let tod = secs.rem_euclid(86_400);
    match sr_wire::format_date(secs.div_euclid(86_400)) {
        Some(d) => Value::String(format!(
            "{}T{:02}:{:02}:{:02}{}",
            d,
            tod / 3600,
            (tod / 60) % 60,
            tod % 60,
            if utc { "Z" } else { "" }
        )),
        None => Value::Null,
    }
}

fn decimal_zero(scale: u32) -> Value {
    Value::String(if scale == 0 {
        "0".into()
    } else {
        format!("0.{}", "0".repeat(scale as usize))
    })
}

fn read_len_bytes<'a>(r: &mut Reader<'a>) -> DResult<&'a [u8]> {
    let n = r.zigzag()?;
    if n < 0 {
        return r.fail(format!("negative length {}", n));
    }
    if n as u64 > r.remaining() as u64 {
        return r.fail(format!(
            "unexpected end of data (length {} but {} bytes left)",
            n,
            r.remaining()
        ));
    }
    r.take(n as usize)
}

fn write_len_bytes(out: &mut Vec<u8>, b: &[u8]) {
    sr_wire::write_zigzag(out, b.len() as i64);
    out.extend_from_slice(b);
}

/// f32 values print with their own shortest form (0.1f32 → 0.1, not 0.10000000149011612).
fn float_value(f: f64, single: Option<f32>) -> Value {
    if f.is_nan() {
        return Value::String("NaN".into());
    }
    if f.is_infinite() {
        return Value::String(if f > 0.0 { "Infinity" } else { "-Infinity" }.into());
    }
    let f = match single {
        Some(s) => s.to_string().parse::<f64>().unwrap_or(f),
        None => f,
    };
    Number::from_f64(f)
        .map(Value::Number)
        .unwrap_or(Value::Null)
}

fn float_input(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => match s.as_str() {
            "NaN" => Some(f64::NAN),
            "Infinity" => Some(f64::INFINITY),
            "-Infinity" => Some(f64::NEG_INFINITY),
            _ => None,
        },
        _ => None,
    }
}

/// "a string", "a number", … for messages.
pub fn kind_of(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "a boolean",
        Value::Number(n) if n.is_f64() => "a number with decimals",
        Value::Number(_) => "a number",
        Value::String(_) => "a string",
        Value::Array(_) => "an array",
        Value::Object(_) => "an object",
    }
}

/// "amount: msg" (the field the pointer ends at), or the message alone for the root.
pub fn labelled(ptr: &str, msg: &str) -> String {
    let leaf = sr_wire::ptr_leaf(ptr);
    if leaf.is_empty() {
        msg.to_string()
    } else if leaf.bytes().all(|c| c.is_ascii_digit()) {
        format!("item {}: {}", leaf, msg)
    } else {
        format!("{}: {}", leaf, msg)
    }
}

fn integral(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| {
            n.as_f64()
                .filter(|f| f.fract() == 0.0 && f.abs() < 9.2e18)
                .map(|f| f as i64)
        }),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn time_error(e: TimeError, what: &str, unit: TimeUnit) -> String {
    match e {
        TimeError::TooPrecise(n) => format!(
            "{} keeps {} — got {} fractional digits",
            what,
            unit.name(),
            n
        ),
        TimeError::Zone => format!("{} has no time zone; drop the offset", what),
        TimeError::Format => format!("expected {} text or a number", what),
    }
}

fn int_input(v: &Value, l: &Option<Logical>, min: i64, max: i64) -> Result<i64, String> {
    let n = match (l, v) {
        (Some(Logical::Date), Value::String(s)) => {
            sr_wire::parse_date(s).ok_or_else(|| format!("\"{}\" is not a date (YYYY-MM-DD)", s))?
        }
        (Some(Logical::TimeMillis), Value::String(s)) => {
            sr_wire::parse_time(s, TimeUnit::Millis)
                .map_err(|e| time_error(e, "time-millis", TimeUnit::Millis))?
        }
        (Some(Logical::TimeMicros), Value::String(s)) => {
            sr_wire::parse_time(s, TimeUnit::Micros)
                .map_err(|e| time_error(e, "time-micros", TimeUnit::Micros))?
        }
        (Some(Logical::Timestamp(u)), Value::String(s)) => {
            sr_wire::parse_timestamp(s, *u, false)
                .map_err(|e| time_error(e, &Logical::Timestamp(*u).name(), *u))?
        }
        (Some(Logical::LocalTimestamp(u)), Value::String(s)) => {
            sr_wire::parse_timestamp(s, *u, true)
                .map_err(|e| time_error(e, &Logical::LocalTimestamp(*u).name(), *u))?
        }
        _ => match integral(v) {
            Some(n) => n,
            None => {
                return Err(match v {
                    Value::Number(_) => "expected a whole number".to_string(),
                    _ => format!(
                        "expected {}, got {}",
                        match l {
                            Some(l) => l.name(),
                            None => "a whole number".into(),
                        },
                        kind_of(v)
                    ),
                })
            }
        },
    };
    if n < min || n > max {
        return Err(format!("{} is out of range ({} to {})", n, min, max));
    }
    Ok(n)
}

fn bytes_input(v: &Value, l: &Option<Logical>, fixed: Option<usize>) -> Result<Vec<u8>, String> {
    if let Some(Logical::Decimal { precision, scale }) = l {
        let text = match v {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => return Err(format!("expected a decimal, got {}", kind_of(v))),
        };
        let name = format!("decimal({},{})", precision, scale);
        let b = sr_wire::decimal_bytes(&text, *precision, *scale).map_err(|e| match e {
            DecimalError::Syntax => format!("\"{}\" is not a decimal number", text),
            DecimalError::Scale(n) => format!(
                "{} allows {} decimal place{} — got {}",
                name,
                scale,
                if *scale == 1 { "" } else { "s" },
                n
            ),
            DecimalError::Precision(n) => format!(
                "{} allows {} digits before the point — got {}",
                name,
                precision - scale,
                n
            ),
        })?;
        return match fixed {
            Some(size) => sr_wire::sign_extend(&b, size)
                .ok_or_else(|| format!("{} does not fit in {} bytes", text, size)),
            None => Ok(b),
        };
    }
    match v {
        Value::String(s) => base64_decode(s).ok_or_else(|| "expected base64 bytes".to_string()),
        _ => Err(format!(
            "expected base64 bytes (a string), got {}",
            kind_of(v)
        )),
    }
}

fn duration_input(v: &Value) -> Result<Vec<u8>, String> {
    let Value::Object(m) = v else {
        return Err(format!(
            "expected {{\"months\", \"days\", \"milliseconds\"}}, got {}",
            kind_of(v)
        ));
    };
    let mut out = Vec::with_capacity(12);
    for k in ["months", "days", "milliseconds"] {
        let n = m
            .get(k)
            .and_then(Value::as_u64)
            .filter(|n| *n <= u64::from(u32::MAX))
            .ok_or_else(|| format!("duration needs \"{}\" (0 to 4294967295)", k))?;
        out.extend_from_slice(&(n as u32).to_le_bytes());
    }
    Ok(out)
}

fn looks_like_uuid(s: &str) -> bool {
    uuid_bytes(s).is_some()
}

fn uuid_bytes(s: &str) -> Option<Vec<u8>> {
    let b = s.as_bytes();
    if b.len() != 36 || [8, 13, 18, 23].iter().any(|i| b[*i] != b'-') {
        return None;
    }
    let hex: Vec<u8> = b.iter().copied().filter(|c| *c != b'-').collect();
    if hex.len() != 32 {
        return None;
    }
    let mut out = Vec::with_capacity(16);
    for pair in hex.chunks(2) {
        let t = std::str::from_utf8(pair).ok()?;
        out.push(u8::from_str_radix(t, 16).ok()?);
    }
    Some(out)
}

fn uuid_text(b: &[u8]) -> String {
    let h: String = b.iter().map(|x| format!("{:02x}", x)).collect();
    if h.len() != 32 {
        return h;
    }
    format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    )
}

#[cfg(test)]
#[path = "sr_avro_tests.rs"]
mod tests;
