//! Protobuf for schema-registry messages: a `.proto` parser for what registries serve (proto3 and basic proto2:
//! package, imports — registry references and the embedded google/protobuf well-known types —, messages, nested
//! messages and enums, scalar types, repeated packed / unpacked, maps, oneof, enums), wire-format decoding to
//! the proto3 JSON mapping (64-bit integers as strings, bytes as base64, enums by name, well-known types in
//! their JSON form) and encoding of that JSON for Produce.
//!
//! Decoded objects use each field's JSON name (lowerCamelCase or `json_name`); encoding accepts the JSON name
//! or the field name. proto3 fields without presence are shown with their default value when absent.
//! Not supported: proto2 groups, extensions, custom option semantics (options are skipped).
//!
//! Pure code (std + serde_json): malformed input returns an error and never panics.

use crate::sr_wire::{self, base64_decode, base64_encode, DResult, Issue, Reader, MAX_DEPTH};
use serde_json::{Map, Number, Value};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Syntax {
    Proto2,
    Proto3,
    Editions,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scalar {
    Double,
    Float,
    Int64,
    Uint64,
    Int32,
    Fixed64,
    Fixed32,
    Bool,
    String,
    Bytes,
    Uint32,
    Sfixed32,
    Sfixed64,
    Sint32,
    Sint64,
}

impl Scalar {
    fn parse(name: &str) -> Option<Scalar> {
        Some(match name {
            "double" => Scalar::Double,
            "float" => Scalar::Float,
            "int64" => Scalar::Int64,
            "uint64" => Scalar::Uint64,
            "int32" => Scalar::Int32,
            "fixed64" => Scalar::Fixed64,
            "fixed32" => Scalar::Fixed32,
            "bool" => Scalar::Bool,
            "string" => Scalar::String,
            "bytes" => Scalar::Bytes,
            "uint32" => Scalar::Uint32,
            "sfixed32" => Scalar::Sfixed32,
            "sfixed64" => Scalar::Sfixed64,
            "sint32" => Scalar::Sint32,
            "sint64" => Scalar::Sint64,
            _ => return None,
        })
    }

    pub fn name(self) -> &'static str {
        match self {
            Scalar::Double => "double",
            Scalar::Float => "float",
            Scalar::Int64 => "int64",
            Scalar::Uint64 => "uint64",
            Scalar::Int32 => "int32",
            Scalar::Fixed64 => "fixed64",
            Scalar::Fixed32 => "fixed32",
            Scalar::Bool => "bool",
            Scalar::String => "string",
            Scalar::Bytes => "bytes",
            Scalar::Uint32 => "uint32",
            Scalar::Sfixed32 => "sfixed32",
            Scalar::Sfixed64 => "sfixed64",
            Scalar::Sint32 => "sint32",
            Scalar::Sint64 => "sint64",
        }
    }

    /// Wire type of a single value.
    fn wire_type(self) -> u8 {
        match self {
            Scalar::Double | Scalar::Fixed64 | Scalar::Sfixed64 => 1,
            Scalar::Float | Scalar::Fixed32 | Scalar::Sfixed32 => 5,
            Scalar::String | Scalar::Bytes => 2,
            _ => 0,
        }
    }

    fn packable(self) -> bool {
        !matches!(self, Scalar::String | Scalar::Bytes)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FieldType {
    Scalar(Scalar),
    Message(usize),
    Enum(usize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Label {
    /// proto3 singular without `optional`: no presence, default when absent.
    Implicit,
    Optional,
    Required,
    Repeated,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Field {
    pub name: String,
    pub json_name: String,
    pub number: u32,
    pub label: Label,
    pub ty: FieldType,
    /// Index into `Message::oneofs` (real oneofs only; proto3 `optional` is not one).
    pub oneof: Option<usize>,
    pub packed: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub full_name: String,
    pub fields: Vec<Field>,
    /// Nested message types in declaration order (map entries included), for Confluent message indexes.
    pub nested: Vec<usize>,
    pub oneofs: Vec<String>,
    pub map_entry: bool,
    pub syntax: Syntax,
}

impl Message {
    pub fn short_name(&self) -> &str {
        self.full_name.rsplit('.').next().unwrap_or(&self.full_name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnumType {
    pub full_name: String,
    pub values: Vec<(String, i32)>,
}

/// A parsed `.proto` file with everything it imports.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProtoSchema {
    pub messages: Vec<Message>,
    pub enums: Vec<EnumType>,
    /// Top-level messages of the main file, in order (message index 0, 1, …).
    pub top: Vec<usize>,
    pub package: String,
}

// ---------------------------------------------------------------------------------------------------------
// Well-known types (embedded so `import "google/protobuf/…"` always resolves)
// ---------------------------------------------------------------------------------------------------------

const WKT: [(&str, &str); 9] = [
    (
        "google/protobuf/timestamp.proto",
        "syntax = \"proto3\"; package google.protobuf; message Timestamp { int64 seconds = 1; int32 nanos = 2; }",
    ),
    (
        "google/protobuf/duration.proto",
        "syntax = \"proto3\"; package google.protobuf; message Duration { int64 seconds = 1; int32 nanos = 2; }",
    ),
    (
        "google/protobuf/wrappers.proto",
        "syntax = \"proto3\"; package google.protobuf; message DoubleValue { double value = 1; } \
         message FloatValue { float value = 1; } message Int64Value { int64 value = 1; } \
         message UInt64Value { uint64 value = 1; } message Int32Value { int32 value = 1; } \
         message UInt32Value { uint32 value = 1; } message BoolValue { bool value = 1; } \
         message StringValue { string value = 1; } message BytesValue { bytes value = 1; }",
    ),
    (
        "google/protobuf/empty.proto",
        "syntax = \"proto3\"; package google.protobuf; message Empty { }",
    ),
    (
        "google/protobuf/struct.proto",
        "syntax = \"proto3\"; package google.protobuf; message Struct { map<string, Value> fields = 1; } \
         message Value { oneof kind { NullValue null_value = 1; double number_value = 2; string string_value = 3; \
         bool bool_value = 4; Struct struct_value = 5; ListValue list_value = 6; } } \
         enum NullValue { NULL_VALUE = 0; } message ListValue { repeated Value values = 1; }",
    ),
    (
        "google/protobuf/any.proto",
        "syntax = \"proto3\"; package google.protobuf; message Any { string type_url = 1; bytes value = 2; }",
    ),
    (
        "google/protobuf/field_mask.proto",
        "syntax = \"proto3\"; package google.protobuf; message FieldMask { repeated string paths = 1; }",
    ),
    (
        "google/protobuf/descriptor.proto",
        "syntax = \"proto2\"; package google.protobuf;",
    ),
    (
        "confluent/meta.proto",
        "syntax = \"proto3\"; package confluent;",
    ),
];

// ---------------------------------------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Ident(String),
    Num(String),
    Str(String),
    Sym(char),
}

struct Token {
    tok: Tok,
    line: usize,
}

fn tokenize(src: &str) -> Result<Vec<Token>, String> {
    let b = src.as_bytes();
    let mut i = 0;
    let mut line = 1;
    let mut out: Vec<Token> = Vec::new();
    while i < b.len() {
        let c = b[i];
        if c == b'\n' {
            line += 1;
            i += 1;
        } else if c.is_ascii_whitespace() {
            i += 1;
        } else if c == b'/' && b.get(i + 1) == Some(&b'/') {
            while i < b.len() && b[i] != b'\n' {
                i += 1;
            }
        } else if c == b'/' && b.get(i + 1) == Some(&b'*') {
            i += 2;
            loop {
                if i + 1 >= b.len() {
                    return Err(format!("line {}: unterminated comment", line));
                }
                if b[i] == b'*' && b[i + 1] == b'/' {
                    i += 2;
                    break;
                }
                if b[i] == b'\n' {
                    line += 1;
                }
                i += 1;
            }
        } else if c.is_ascii_alphabetic()
            || c == b'_'
            || (c == b'.'
                && b.get(i + 1)
                    .is_some_and(|n| n.is_ascii_alphabetic() || *n == b'_'))
        {
            let s = i;
            i += 1;
            while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'_' || b[i] == b'.') {
                i += 1;
            }
            out.push(Token {
                tok: Tok::Ident(src[s..i].to_string()),
                line,
            });
        } else if c.is_ascii_digit() || (c == b'.' && b.get(i + 1).is_some_and(u8::is_ascii_digit))
        {
            let s = i;
            while i < b.len()
                && (b[i].is_ascii_alphanumeric()
                    || b[i] == b'.'
                    || ((b[i] == b'+' || b[i] == b'-') && matches!(b[i - 1], b'e' | b'E')))
            {
                i += 1;
            }
            out.push(Token {
                tok: Tok::Num(src[s..i].to_string()),
                line,
            });
        } else if c == b'"' || c == b'\'' {
            let quote = c;
            i += 1;
            let mut val: Vec<u8> = Vec::new();
            loop {
                let Some(&ch) = b.get(i) else {
                    return Err(format!("line {}: unterminated string", line));
                };
                i += 1;
                if ch == quote {
                    break;
                }
                if ch == b'\n' {
                    return Err(format!("line {}: newline in a string", line));
                }
                if ch == b'\\' {
                    let Some(&e) = b.get(i) else {
                        return Err(format!("line {}: unterminated string", line));
                    };
                    i += 1;
                    match e {
                        b'n' => val.push(b'\n'),
                        b't' => val.push(b'\t'),
                        b'r' => val.push(b'\r'),
                        b'0'..=b'7' => {
                            let mut v = u32::from(e - b'0');
                            for _ in 0..2 {
                                match b.get(i) {
                                    Some(d @ b'0'..=b'7') => {
                                        v = v * 8 + u32::from(d - b'0');
                                        i += 1;
                                    }
                                    _ => break,
                                }
                            }
                            val.push((v & 0xff) as u8);
                        }
                        b'x' | b'X' => {
                            let mut v = 0u32;
                            let mut n = 0;
                            while n < 2 {
                                match b.get(i).and_then(|d| (*d as char).to_digit(16)) {
                                    Some(d) => {
                                        v = v * 16 + d;
                                        i += 1;
                                        n += 1;
                                    }
                                    None => break,
                                }
                            }
                            val.push(v as u8);
                        }
                        other => val.push(other),
                    }
                } else {
                    val.push(ch);
                }
            }
            let text = String::from_utf8_lossy(&val).into_owned();
            // Adjacent string literals concatenate.
            if let Some(Token {
                tok: Tok::Str(prev),
                ..
            }) = out.last_mut()
            {
                prev.push_str(&text);
            } else {
                out.push(Token {
                    tok: Tok::Str(text),
                    line,
                });
            }
        } else if b"=;{}[]()<>,:-+/".contains(&c) {
            out.push(Token {
                tok: Tok::Sym(c as char),
                line,
            });
            i += 1;
        } else {
            return Err(format!(
                "line {}: unexpected character '{}'",
                line, c as char
            ));
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------------------
// Parser (syntax tree with unresolved type names)
// ---------------------------------------------------------------------------------------------------------

struct FieldAst {
    name: String,
    number: u32,
    label: Label,
    type_name: String,
    oneof: Option<usize>,
    json_name: Option<String>,
    packed: Option<bool>,
}

struct MsgAst {
    name: String,
    fields: Vec<FieldAst>,
    messages: Vec<MsgAst>,
    enums: Vec<EnumAst>,
    oneofs: Vec<String>,
    map_entry: bool,
}

struct EnumAst {
    name: String,
    values: Vec<(String, i32)>,
}

struct FileAst {
    syntax: Syntax,
    package: String,
    imports: Vec<String>,
    messages: Vec<MsgAst>,
    enums: Vec<EnumAst>,
}

struct P {
    toks: Vec<Token>,
    i: usize,
    syntax: Syntax,
}

const MAX_FIELD_NUMBER: i64 = (1 << 29) - 1;

impl P {
    fn line(&self) -> usize {
        self.toks
            .get(self.i)
            .or(self.toks.last())
            .map(|t| t.line)
            .unwrap_or(1)
    }

    fn err<T>(&self, msg: impl Into<String>) -> Result<T, String> {
        Err(format!("line {}: {}", self.line(), msg.into()))
    }

    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.i).map(|t| &t.tok)
    }

    fn next(&mut self) -> Result<Tok, String> {
        match self.toks.get(self.i) {
            Some(t) => {
                self.i += 1;
                Ok(t.tok.clone())
            }
            None => self.err("unexpected end of file"),
        }
    }

    fn is_sym(&self, c: char) -> bool {
        self.peek() == Some(&Tok::Sym(c))
    }

    fn eat_sym(&mut self, c: char) -> bool {
        if self.is_sym(c) {
            self.i += 1;
            true
        } else {
            false
        }
    }

    fn expect_sym(&mut self, c: char) -> Result<(), String> {
        if self.eat_sym(c) {
            Ok(())
        } else {
            self.err(format!("expected '{}'", c))
        }
    }

    fn ident(&mut self) -> Result<String, String> {
        match self.next()? {
            Tok::Ident(s) => Ok(s),
            _ => {
                self.i -= 1;
                self.err("expected a name")
            }
        }
    }

    fn string(&mut self) -> Result<String, String> {
        match self.next()? {
            Tok::Str(s) => Ok(s),
            _ => {
                self.i -= 1;
                self.err("expected a string")
            }
        }
    }

    fn int(&mut self) -> Result<i64, String> {
        let neg = self.eat_sym('-');
        let text = match self.next()? {
            Tok::Num(s) => s,
            _ => {
                self.i -= 1;
                return self.err("expected a number");
            }
        };
        let v = if let Some(h) = text.strip_prefix("0x").or(text.strip_prefix("0X")) {
            i64::from_str_radix(h, 16).ok()
        } else if text.len() > 1 && text.starts_with('0') {
            i64::from_str_radix(&text[1..], 8).ok()
        } else {
            text.parse::<i64>().ok()
        };
        match v {
            Some(v) => Ok(if neg { -v } else { v }),
            None => self.err(format!("\"{}\" is not a whole number", text)),
        }
    }

    /// Skips a constant (scalar, identifier, string, or `{ … }` aggregate).
    fn skip_value(&mut self) -> Result<(), String> {
        if self.is_sym('{') {
            return self.skip_braces();
        }
        self.eat_sym('-');
        self.eat_sym('+');
        self.next().map(|_| ())
    }

    /// Skips a balanced `{ … }` block.
    fn skip_braces(&mut self) -> Result<(), String> {
        self.expect_sym('{')?;
        let mut depth = 1;
        while depth > 0 {
            match self.next()? {
                Tok::Sym('{') => depth += 1,
                Tok::Sym('}') => depth -= 1,
                _ => {}
            }
        }
        Ok(())
    }

    fn skip_statement(&mut self) -> Result<(), String> {
        loop {
            if self.is_sym('{') {
                self.skip_braces()?;
                self.eat_sym(';');
                return Ok(());
            }
            if let Tok::Sym(';') = self.next()? {
                return Ok(());
            }
        }
    }

    /// `option name = value;` (the keyword already consumed).
    fn skip_option(&mut self) -> Result<(), String> {
        while !self.is_sym('=') {
            self.next()?;
        }
        self.expect_sym('=')?;
        self.skip_value()?;
        self.expect_sym(';')
    }

    fn file(&mut self) -> Result<FileAst, String> {
        let mut f = FileAst {
            syntax: Syntax::Proto2,
            package: String::new(),
            imports: Vec::new(),
            messages: Vec::new(),
            enums: Vec::new(),
        };
        while self.peek().is_some() {
            if self.eat_sym(';') {
                continue;
            }
            let kw = self.ident()?;
            match kw.as_str() {
                "syntax" => {
                    self.expect_sym('=')?;
                    let s = self.string()?;
                    f.syntax = match s.as_str() {
                        "proto3" => Syntax::Proto3,
                        "proto2" => Syntax::Proto2,
                        _ => return self.err(format!("unknown syntax \"{}\"", s)),
                    };
                    self.syntax = f.syntax;
                    self.expect_sym(';')?;
                }
                "edition" => {
                    self.expect_sym('=')?;
                    self.string()?;
                    f.syntax = Syntax::Editions;
                    self.syntax = f.syntax;
                    self.expect_sym(';')?;
                }
                "package" => {
                    f.package = self.ident()?;
                    self.expect_sym(';')?;
                }
                "import" => {
                    if matches!(self.peek(), Some(Tok::Ident(w)) if w == "public" || w == "weak") {
                        self.i += 1;
                    }
                    f.imports.push(self.string()?);
                    self.expect_sym(';')?;
                }
                "option" => self.skip_option()?,
                "message" => f.messages.push(self.message()?),
                "enum" => f.enums.push(self.enumeration()?),
                "service" | "extend" => {
                    self.ident()?;
                    self.skip_braces()?;
                }
                other => return self.err(format!("unexpected \"{}\"", other)),
            }
        }
        Ok(f)
    }

    fn message(&mut self) -> Result<MsgAst, String> {
        let name = self.ident()?;
        let mut m = MsgAst {
            name,
            fields: Vec::new(),
            messages: Vec::new(),
            enums: Vec::new(),
            oneofs: Vec::new(),
            map_entry: false,
        };
        self.expect_sym('{')?;
        self.body(&mut m, None)?;
        Ok(m)
    }

    /// Message or oneof body up to its closing brace.
    fn body(&mut self, m: &mut MsgAst, oneof: Option<usize>) -> Result<(), String> {
        loop {
            if self.eat_sym('}') {
                return Ok(());
            }
            if self.eat_sym(';') {
                continue;
            }
            let word = match self.peek() {
                Some(Tok::Ident(w)) => w.clone(),
                Some(_) => return self.err("expected a field or a declaration"),
                None => return self.err("missing '}'"),
            };
            match word.as_str() {
                "message" if oneof.is_none() => {
                    self.i += 1;
                    let nested = self.message()?;
                    m.messages.push(nested);
                }
                "enum" if oneof.is_none() => {
                    self.i += 1;
                    let e = self.enumeration()?;
                    m.enums.push(e);
                }
                "oneof" if oneof.is_none() => {
                    self.i += 1;
                    let name = self.ident()?;
                    m.oneofs.push(name);
                    let idx = m.oneofs.len() - 1;
                    self.expect_sym('{')?;
                    self.body(m, Some(idx))?;
                }
                "option" => {
                    self.i += 1;
                    self.skip_option()?;
                }
                "reserved" | "extensions" => {
                    self.i += 1;
                    self.skip_statement()?;
                }
                "extend" => {
                    self.i += 1;
                    self.ident()?;
                    self.skip_braces()?;
                }
                "map"
                    if matches!(
                        self.toks.get(self.i + 1).map(|t| &t.tok),
                        Some(Tok::Sym('<'))
                    ) =>
                {
                    self.i += 1;
                    self.map_field(m, oneof)?;
                }
                _ => self.field(m, oneof)?,
            }
        }
    }

    fn field_options(&mut self, f: &mut FieldAst) -> Result<(), String> {
        if !self.eat_sym('[') {
            return Ok(());
        }
        loop {
            // Option name: ident, or (custom.name) possibly followed by .sub
            let mut name = String::new();
            loop {
                match self.next()? {
                    Tok::Ident(s) => name.push_str(&s),
                    Tok::Sym('(') => name.push('('),
                    Tok::Sym(')') => name.push(')'),
                    _ => return self.err("expected an option name"),
                }
                if self.is_sym('=') {
                    break;
                }
            }
            self.expect_sym('=')?;
            match name.as_str() {
                "packed" => {
                    let v = self.ident()?;
                    f.packed = Some(v == "true");
                }
                "json_name" => f.json_name = Some(self.string()?),
                _ => self.skip_value()?,
            }
            if self.eat_sym(']') {
                return Ok(());
            }
            self.expect_sym(',')?;
        }
    }

    fn field_number(&mut self) -> Result<u32, String> {
        self.expect_sym('=')?;
        let n = self.int()?;
        if !(1..=MAX_FIELD_NUMBER).contains(&n) {
            return self.err(format!("field number {} is out of range", n));
        }
        Ok(n as u32)
    }

    fn field(&mut self, m: &mut MsgAst, oneof: Option<usize>) -> Result<(), String> {
        let mut label = match self.syntax {
            Syntax::Proto3 => Label::Implicit,
            _ => Label::Optional,
        };
        let mut ty = self.ident()?;
        match ty.as_str() {
            "repeated" | "optional" | "required" if oneof.is_none() => {
                label = match ty.as_str() {
                    "repeated" => Label::Repeated,
                    "required" => Label::Required,
                    _ => Label::Optional,
                };
                if matches!(self.peek(), Some(Tok::Ident(w)) if w == "map")
                    && label == Label::Repeated
                {
                    return self.err("map fields cannot be repeated");
                }
                ty = self.ident()?;
            }
            _ => {}
        }
        if oneof.is_some() {
            label = Label::Optional;
        }
        if ty == "group" {
            return self.err("proto2 groups are not supported");
        }
        let name = self.ident()?;
        let number = self.field_number()?;
        let mut f = FieldAst {
            name,
            number,
            label,
            type_name: ty,
            oneof,
            json_name: None,
            packed: None,
        };
        self.field_options(&mut f)?;
        self.expect_sym(';')?;
        m.fields.push(f);
        Ok(())
    }

    /// `map<K, V> name = n;` → a repeated field of a synthetic `NameEntry { K key = 1; V value = 2; }`.
    fn map_field(&mut self, m: &mut MsgAst, oneof: Option<usize>) -> Result<(), String> {
        if oneof.is_some() {
            return self.err("map fields cannot be in a oneof");
        }
        self.expect_sym('<')?;
        let key = self.ident()?;
        self.expect_sym(',')?;
        let value = self.ident()?;
        self.expect_sym('>')?;
        let key_scalar = Scalar::parse(&key);
        if !matches!(key_scalar, Some(s) if !matches!(s, Scalar::Double | Scalar::Float | Scalar::Bytes))
        {
            return self.err(format!("\"{}\" cannot be a map key", key));
        }
        let name = self.ident()?;
        let number = self.field_number()?;
        let entry_name = format!("{}Entry", camel(&name, true));
        let kv = |n: &str, number: u32, t: String| FieldAst {
            name: n.to_string(),
            number,
            label: Label::Implicit,
            type_name: t,
            oneof: None,
            json_name: None,
            packed: None,
        };
        m.messages.push(MsgAst {
            name: entry_name.clone(),
            fields: vec![kv("key", 1, key), kv("value", 2, value)],
            messages: Vec::new(),
            enums: Vec::new(),
            oneofs: Vec::new(),
            map_entry: true,
        });
        let mut f = FieldAst {
            name,
            number,
            label: Label::Repeated,
            type_name: entry_name,
            oneof: None,
            json_name: None,
            packed: None,
        };
        self.field_options(&mut f)?;
        self.expect_sym(';')?;
        m.fields.push(f);
        Ok(())
    }

    fn enumeration(&mut self) -> Result<EnumAst, String> {
        let name = self.ident()?;
        self.expect_sym('{')?;
        let mut values = Vec::new();
        loop {
            if self.eat_sym('}') {
                break;
            }
            if self.eat_sym(';') {
                continue;
            }
            let w = self.ident()?;
            match w.as_str() {
                "option" => self.skip_option()?,
                "reserved" => self.skip_statement()?,
                _ => {
                    self.expect_sym('=')?;
                    let n = self.int()?;
                    let n = i32::try_from(n)
                        .or_else(|_| self.err(format!("enum value {} is out of range", n)))?;
                    if self.is_sym('[') {
                        let mut dummy = FieldAst {
                            name: String::new(),
                            number: 0,
                            label: Label::Optional,
                            type_name: String::new(),
                            oneof: None,
                            json_name: None,
                            packed: None,
                        };
                        self.field_options(&mut dummy)?;
                    }
                    self.expect_sym(';')?;
                    values.push((w, n));
                }
            }
        }
        if values.is_empty() {
            return self.err(format!("enum {} has no values", name));
        }
        Ok(EnumAst { name, values })
    }
}

/// protoc's JSON name: underscores removed, the next letter upper-cased.
fn camel(name: &str, upper_first: bool) -> String {
    let mut out = String::with_capacity(name.len());
    let mut up = upper_first;
    for c in name.chars() {
        if c == '_' {
            up = true;
        } else if up {
            out.extend(c.to_uppercase());
            up = false;
        } else {
            out.push(c);
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------------------
// Linking: names → indexes
// ---------------------------------------------------------------------------------------------------------

enum Def {
    Msg(usize),
    Enum(usize),
}

struct Linker {
    messages: Vec<Message>,
    enums: Vec<EnumType>,
    names: HashMap<String, Def>,
    /// (message index, field ast, scope) waiting for type resolution.
    pending: Vec<(usize, FieldAst, String)>,
}

impl Linker {
    fn add_enum(&mut self, scope: &str, e: EnumAst) -> Result<(), String> {
        let full = join(scope, &e.name);
        if self.names.contains_key(&full) {
            return Err(format!("\"{}\" is defined twice", full));
        }
        self.names.insert(full.clone(), Def::Enum(self.enums.len()));
        self.enums.push(EnumType {
            full_name: full,
            values: e.values,
        });
        Ok(())
    }

    fn add_message(&mut self, scope: &str, m: MsgAst, syntax: Syntax) -> Result<usize, String> {
        let full = join(scope, &m.name);
        if self.names.contains_key(&full) {
            return Err(format!("\"{}\" is defined twice", full));
        }
        let idx = self.messages.len();
        self.names.insert(full.clone(), Def::Msg(idx));
        self.messages.push(Message {
            full_name: full.clone(),
            fields: Vec::new(),
            nested: Vec::new(),
            oneofs: m.oneofs,
            map_entry: m.map_entry,
            syntax,
        });
        for e in m.enums {
            self.add_enum(&full, e)?;
        }
        let mut nested = Vec::new();
        for n in m.messages {
            nested.push(self.add_message(&full, n, syntax)?);
        }
        self.messages[idx].nested = nested;
        let mut numbers: Vec<u32> = Vec::new();
        for f in m.fields {
            if numbers.contains(&f.number) {
                return Err(format!("{} uses field number {} twice", full, f.number));
            }
            numbers.push(f.number);
            self.pending.push((idx, f, full.clone()));
        }
        Ok(idx)
    }

    fn resolve(&self, name: &str, scope: &str) -> Option<&Def> {
        if let Some(abs) = name.strip_prefix('.') {
            return self.names.get(abs);
        }
        let parts: Vec<&str> = if scope.is_empty() {
            Vec::new()
        } else {
            scope.split('.').collect()
        };
        for k in (0..=parts.len()).rev() {
            let cand = join(&parts[..k].join("."), name);
            if let Some(d) = self.names.get(&cand) {
                return Some(d);
            }
        }
        None
    }

    fn link(mut self) -> Result<(Vec<Message>, Vec<EnumType>), String> {
        let pending = std::mem::take(&mut self.pending);
        for (idx, f, scope) in pending {
            let ty = match Scalar::parse(&f.type_name) {
                Some(s) => FieldType::Scalar(s),
                None => match self.resolve(&f.type_name, &scope) {
                    Some(Def::Msg(i)) => FieldType::Message(*i),
                    Some(Def::Enum(i)) => FieldType::Enum(*i),
                    None => {
                        return Err(format!(
                            "unknown type \"{}\" (field {} of {})",
                            f.type_name, f.name, scope
                        ))
                    }
                },
            };
            let json_name = f.json_name.clone().unwrap_or_else(|| camel(&f.name, false));
            self.messages[idx].fields.push(Field {
                name: f.name,
                json_name,
                number: f.number,
                label: f.label,
                ty,
                oneof: f.oneof,
                packed: f.packed,
            });
        }
        Ok((self.messages, self.enums))
    }
}

fn join(scope: &str, name: &str) -> String {
    if scope.is_empty() {
        name.to_string()
    } else {
        format!("{}.{}", scope, name)
    }
}

const WKT_TIMESTAMP: &str = "google.protobuf.Timestamp";
const WKT_DURATION: &str = "google.protobuf.Duration";
const WKT_STRUCT: &str = "google.protobuf.Struct";
const WKT_VALUE: &str = "google.protobuf.Value";
const WKT_LIST: &str = "google.protobuf.ListValue";
const WKT_FIELD_MASK: &str = "google.protobuf.FieldMask";
const WKT_ANY: &str = "google.protobuf.Any";
const WKT_EMPTY: &str = "google.protobuf.Empty";

fn is_wrapper(name: &str) -> bool {
    matches!(
        name,
        "google.protobuf.DoubleValue"
            | "google.protobuf.FloatValue"
            | "google.protobuf.Int64Value"
            | "google.protobuf.UInt64Value"
            | "google.protobuf.Int32Value"
            | "google.protobuf.UInt32Value"
            | "google.protobuf.BoolValue"
            | "google.protobuf.StringValue"
            | "google.protobuf.BytesValue"
    )
}

impl ProtoSchema {
    /// Parses `main`; `imports` are (import path, .proto text) pairs, e.g. from registry references.
    /// google/protobuf well-known types are built in.
    pub fn parse(main: &str, imports: &[(String, String)]) -> Result<ProtoSchema, String> {
        let mut files: Vec<FileAst> = Vec::new();
        let mut loaded: Vec<String> = Vec::new();
        let mut queue: Vec<(String, String)> = vec![(String::new(), main.to_string())];
        while let Some((path, text)) = queue.pop() {
            if files.len() > 64 {
                return Err("too many imported files".into());
            }
            let mut p = P {
                toks: tokenize(&text).map_err(|e| prefix(&path, e))?,
                i: 0,
                syntax: Syntax::Proto2,
            };
            let f = p.file().map_err(|e| prefix(&path, e))?;
            for imp in &f.imports {
                if loaded.contains(imp) {
                    continue;
                }
                loaded.push(imp.clone());
                let found = imports
                    .iter()
                    .find(|(n, _)| n == imp)
                    .map(|(_, t)| t.clone())
                    .or_else(|| {
                        WKT.iter()
                            .find(|(n, _)| n == imp)
                            .map(|(_, t)| t.to_string())
                    });
                // A missing import only matters if one of its types is used (reported by the linker).
                if let Some(t) = found {
                    queue.push((imp.clone(), t));
                }
            }
            files.push(f);
        }
        let mut linker = Linker {
            messages: Vec::new(),
            enums: Vec::new(),
            names: HashMap::new(),
            pending: Vec::new(),
        };
        let mut top = Vec::new();
        let mut package = String::new();
        for (i, f) in files.into_iter().enumerate() {
            if i == 0 {
                package = f.package.clone();
            }
            for e in f.enums {
                linker.add_enum(&f.package, e)?;
            }
            for m in f.messages {
                let idx = linker.add_message(&f.package, m, f.syntax)?;
                if i == 0 {
                    top.push(idx);
                }
            }
        }
        let (messages, enums) = linker.link()?;
        Ok(ProtoSchema {
            messages,
            enums,
            top,
            package,
        })
    }

    /// The message a Confluent message-index path names: [i] = i-th top-level message, then nested ones.
    pub fn message_at(&self, indexes: &[i64]) -> Option<usize> {
        let first = usize::try_from(*indexes.first()?).ok()?;
        let mut cur = *self.top.get(first)?;
        for i in &indexes[1..] {
            cur = *self.messages[cur].nested.get(usize::try_from(*i).ok()?)?;
        }
        Some(cur)
    }

    /// Message-index path of a message of the main file (inverse of `message_at`).
    pub fn index_path(&self, msg: usize) -> Option<Vec<i64>> {
        fn walk(s: &ProtoSchema, cur: usize, target: usize, path: &mut Vec<i64>) -> bool {
            if cur == target {
                return true;
            }
            for (i, n) in s.messages[cur].nested.iter().enumerate() {
                path.push(i as i64);
                if walk(s, *n, target, path) {
                    return true;
                }
                path.pop();
            }
            false
        }
        for (i, t) in self.top.iter().enumerate() {
            let mut path = vec![i as i64];
            if walk(self, *t, msg, &mut path) {
                return Some(path);
            }
        }
        None
    }

    pub fn find_message(&self, name: &str) -> Option<usize> {
        let name = name.trim_start_matches('.');
        self.messages
            .iter()
            .position(|m| m.full_name == name)
            .or_else(|| {
                self.messages
                    .iter()
                    .position(|m| !m.map_entry && m.short_name() == name)
            })
    }

    /// The message Produce uses: the first top-level message of the main file.
    pub fn default_message(&self) -> Option<usize> {
        self.top.first().copied()
    }

    // -----------------------------------------------------------------------------------------------------
    // Decoding
    // -----------------------------------------------------------------------------------------------------

    /// Decodes a whole message of type `msg`.
    pub fn decode(&self, msg: usize, body: &[u8]) -> DResult<Value> {
        let mut r = Reader::new(body);
        self.read_message(msg, &mut r, 0)
    }

    fn read_message(&self, msg: usize, r: &mut Reader<'_>, depth: usize) -> DResult<Value> {
        if depth > MAX_DEPTH {
            return r.fail("data nested too deeply");
        }
        let Some(m) = self.messages.get(msg) else {
            return r.fail("unknown message type");
        };
        // Values per field (index into m.fields), in arrival order.
        let mut seen: Vec<Option<Value>> = vec![None; m.fields.len()];
        let mut lists: Vec<Vec<Value>> = vec![Vec::new(); m.fields.len()];
        let mut maps: Vec<Map<String, Value>> = vec![Map::new(); m.fields.len()];
        while !r.at_end() {
            let key = r.varint()?;
            let number = key >> 3;
            let wt = (key & 7) as u8;
            if number == 0 || number > MAX_FIELD_NUMBER as u64 {
                return r.fail(format!("invalid field number {}", number));
            }
            let Some(fi) = m.fields.iter().position(|f| u64::from(f.number) == number) else {
                skip_field(r, wt, number, 0)?;
                continue;
            };
            let f = &m.fields[fi];
            let packed_scalar = match f.ty {
                FieldType::Scalar(s) => s.packable() && wt == 2 && f.label == Label::Repeated,
                FieldType::Enum(_) => wt == 2 && f.label == Label::Repeated,
                FieldType::Message(_) => false,
            };
            if packed_scalar {
                let n = len_prefix(r)?;
                let mut c = r.child(n)?;
                while !c.at_end() {
                    c.count_items(1)?;
                    let v = self.read_single(f, &mut c, depth)?;
                    lists[fi].push(v);
                }
                r.absorb(&c);
                continue;
            }
            let expect = match f.ty {
                FieldType::Scalar(s) => s.wire_type(),
                FieldType::Enum(_) => 0,
                FieldType::Message(_) => 2,
            };
            if wt != expect {
                return r.fail(format!(
                    "field {} ({}) arrived with wire type {}, expected {}",
                    f.name, number, wt, expect
                ));
            }
            let v = self.read_single(f, r, depth)?;
            if f.label == Label::Repeated {
                r.count_items(1)?;
                match (f.ty, self.map_entry_of(f)) {
                    (FieldType::Message(_), Some(entry)) => {
                        let (k, val) = self.map_pair(entry, v);
                        maps[fi].insert(k, val);
                    }
                    _ => lists[fi].push(v),
                }
            } else {
                // A oneof member clears the others.
                if let Some(o) = f.oneof {
                    for (j, other) in m.fields.iter().enumerate() {
                        if j != fi && other.oneof == Some(o) {
                            seen[j] = None;
                        }
                    }
                }
                seen[fi] = Some(v);
            }
        }
        let mut out = Map::new();
        for (fi, f) in m.fields.iter().enumerate() {
            let v = if f.label == Label::Repeated {
                if self.map_entry_of(f).is_some() {
                    Value::Object(std::mem::take(&mut maps[fi]))
                } else {
                    Value::Array(std::mem::take(&mut lists[fi]))
                }
            } else if let Some(v) = seen[fi].take() {
                v
            } else if f.label == Label::Implicit && f.oneof.is_none() {
                match f.ty {
                    FieldType::Message(_) => continue,
                    _ => self.default_of(f.ty),
                }
            } else {
                continue;
            };
            out.insert(f.json_name.clone(), v);
        }
        self.well_known(m, Value::Object(out))
            .or_else(|e| r.fail(e))
    }

    fn map_entry_of(&self, f: &Field) -> Option<usize> {
        match f.ty {
            FieldType::Message(i) if self.messages[i].map_entry => Some(i),
            _ => None,
        }
    }

    /// A decoded map entry object {"key": k, "value": v} → (key text, value).
    fn map_pair(&self, entry: usize, v: Value) -> (String, Value) {
        let e = &self.messages[entry];
        let mut obj = match v {
            Value::Object(o) => o,
            _ => Map::new(),
        };
        let key = match obj.remove("key") {
            Some(Value::String(s)) => s,
            Some(Value::Bool(b)) => b.to_string(),
            Some(Value::Number(n)) => n.to_string(),
            _ => String::new(),
        };
        let value = obj.remove("value").unwrap_or_else(|| {
            e.fields
                .iter()
                .find(|f| f.number == 2)
                .map(|f| match f.ty {
                    FieldType::Message(_) => Value::Object(Map::new()),
                    t => self.default_of(t),
                })
                .unwrap_or(Value::Null)
        });
        (key, value)
    }

    fn default_of(&self, t: FieldType) -> Value {
        match t {
            FieldType::Scalar(s) => match s {
                Scalar::Bool => Value::Bool(false),
                Scalar::String | Scalar::Bytes => Value::String(String::new()),
                Scalar::Int64
                | Scalar::Uint64
                | Scalar::Sint64
                | Scalar::Fixed64
                | Scalar::Sfixed64 => Value::String("0".into()),
                Scalar::Double | Scalar::Float => Value::Number(Number::from(0i64)),
                _ => Value::Number(Number::from(0i64)),
            },
            FieldType::Enum(e) => match self.enums.get(e).and_then(|e| e.values.first()) {
                Some((n, _)) => Value::String(n.clone()),
                None => Value::from(0i64),
            },
            FieldType::Message(_) => Value::Null,
        }
    }

    fn read_single(&self, f: &Field, r: &mut Reader<'_>, depth: usize) -> DResult<Value> {
        Ok(match f.ty {
            FieldType::Scalar(s) => match s {
                Scalar::Int32 => Value::from(i64::from(r.varint()? as i32)),
                Scalar::Uint32 => Value::from(i64::from(r.varint()? as u32)),
                Scalar::Sint32 => Value::from(i64::from(sr_wire::zigzag_decode(
                    r.varint()? & 0xffff_ffff,
                ) as i32)),
                Scalar::Int64 => Value::String((r.varint()? as i64).to_string()),
                Scalar::Uint64 => Value::String(r.varint()?.to_string()),
                Scalar::Sint64 => Value::String(r.zigzag()?.to_string()),
                Scalar::Bool => Value::Bool(r.varint()? != 0),
                Scalar::Fixed32 => Value::from(i64::from(r.fixed32()?)),
                Scalar::Sfixed32 => Value::from(i64::from(r.fixed32()? as i32)),
                Scalar::Float => float_json(f64::from(f32::from_bits(r.fixed32()?)), true),
                Scalar::Fixed64 => Value::String(r.fixed64()?.to_string()),
                Scalar::Sfixed64 => Value::String((r.fixed64()? as i64).to_string()),
                Scalar::Double => float_json(f64::from_bits(r.fixed64()?), false),
                Scalar::String => {
                    let n = len_prefix(r)?;
                    let b = r.take(n)?;
                    match std::str::from_utf8(b) {
                        Ok(s) => Value::String(s.to_string()),
                        Err(_) => return r.fail(format!("field {} is not valid UTF-8", f.name)),
                    }
                }
                Scalar::Bytes => {
                    let n = len_prefix(r)?;
                    Value::String(base64_encode(r.take(n)?))
                }
            },
            FieldType::Enum(e) => {
                let n = r.varint()? as i32;
                match self
                    .enums
                    .get(e)
                    .and_then(|e| e.values.iter().find(|(_, v)| *v == n))
                {
                    Some((name, _)) => Value::String(name.clone()),
                    None => Value::from(i64::from(n)),
                }
            }
            FieldType::Message(mi) => {
                let n = len_prefix(r)?;
                let mut c = r.child(n)?;
                let v = self.read_message(mi, &mut c, depth + 1)?;
                r.absorb(&c);
                v
            }
        })
    }

    /// Well-known types in their JSON form (the decoded object otherwise).
    fn well_known(&self, m: &Message, v: Value) -> Result<Value, String> {
        let name = m.full_name.as_str();
        let get = |k: &str| v.get(k).cloned();
        let int = |k: &str| -> i64 {
            match get(k) {
                Some(Value::String(s)) => s.parse().unwrap_or(0),
                Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                _ => 0,
            }
        };
        Ok(match name {
            WKT_TIMESTAMP => Value::String(timestamp_text(int("seconds"), int("nanos"))?),
            WKT_DURATION => Value::String(duration_text(int("seconds"), int("nanos"))?),
            WKT_EMPTY => Value::Object(Map::new()),
            WKT_STRUCT => get("fields").unwrap_or(Value::Object(Map::new())),
            WKT_LIST => get("values").unwrap_or(Value::Array(Vec::new())),
            WKT_VALUE => {
                if get("nullValue").is_some() {
                    Value::Null
                } else if let Some(n) = get("numberValue") {
                    n
                } else if let Some(s) = get("stringValue") {
                    s
                } else if let Some(b) = get("boolValue") {
                    b
                } else if let Some(s) = get("structValue") {
                    s
                } else if let Some(l) = get("listValue") {
                    l
                } else {
                    Value::Null
                }
            }
            WKT_FIELD_MASK => {
                let paths: Vec<String> = match get("paths") {
                    Some(Value::Array(a)) => a
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|p| {
                            p.split('.')
                                .map(|s| camel(s, false))
                                .collect::<Vec<_>>()
                                .join(".")
                        })
                        .collect(),
                    _ => Vec::new(),
                };
                Value::String(paths.join(","))
            }
            WKT_ANY => {
                let mut o = Map::new();
                o.insert(
                    "@type".into(),
                    get("typeUrl").unwrap_or(Value::String(String::new())),
                );
                o.insert(
                    "value".into(),
                    get("value").unwrap_or(Value::String(String::new())),
                );
                Value::Object(o)
            }
            n if is_wrapper(n) => get("value").unwrap_or_else(|| {
                m.fields
                    .first()
                    .map(|f| self.default_of(f.ty))
                    .unwrap_or(Value::Null)
            }),
            _ => v,
        })
    }

    // -----------------------------------------------------------------------------------------------------
    // Encoding (validation included)
    // -----------------------------------------------------------------------------------------------------

    /// Encodes the proto3 JSON form of a `msg` message; every problem is reported with its JSON pointer.
    pub fn encode(&self, msg: usize, value: &Value) -> Result<Vec<u8>, Vec<Issue>> {
        let mut out = Vec::new();
        let mut issues = Vec::new();
        self.write_message(msg, value, "", &mut out, &mut issues, 0);
        if issues.is_empty() {
            Ok(out)
        } else {
            Err(issues)
        }
    }

    fn write_message(
        &self,
        msg: usize,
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
        let Some(m) = self.messages.get(msg) else {
            issues.push(Issue::new(ptr, "unknown message type"));
            return;
        };
        let canonical = match self.well_known_input(m, v) {
            Ok(Some(c)) => c,
            Ok(None) => v.clone(),
            Err(e) => {
                issues.push(Issue::new(ptr, labelled(ptr, &e)));
                return;
            }
        };
        let Value::Object(obj) = &canonical else {
            issues.push(Issue::new(
                ptr,
                labelled(
                    ptr,
                    &format!(
                        "expected an object ({}), got {}",
                        m.short_name(),
                        kind_of(v)
                    ),
                ),
            ));
            return;
        };
        // Which field each key names.
        let mut by_field: Vec<Option<(&String, &Value)>> = vec![None; m.fields.len()];
        for (k, val) in obj.iter() {
            match m
                .fields
                .iter()
                .position(|f| &f.json_name == k || &f.name == k)
            {
                Some(i) => by_field[i] = Some((k, val)),
                None => issues.push(Issue::new(
                    &sr_wire::ptr_push(ptr, k),
                    format!("{} is not a field of {}", k, m.short_name()),
                )),
            }
        }
        for (o, oname) in m.oneofs.iter().enumerate() {
            let set: Vec<&str> = m
                .fields
                .iter()
                .zip(by_field.iter())
                .filter(|(f, x)| f.oneof == Some(o) && x.is_some_and(|(_, v)| !v.is_null()))
                .map(|(f, _)| f.json_name.as_str())
                .collect();
            if set.len() > 1 {
                issues.push(Issue::new(
                    ptr,
                    format!(
                        "only one of {} may be set (oneof {})",
                        set.join(", "),
                        oname
                    ),
                ));
            }
        }
        let mut order: Vec<usize> = (0..m.fields.len()).collect();
        order.sort_by_key(|i| m.fields[*i].number);
        for i in order {
            let f = &m.fields[i];
            let Some((k, val)) = by_field[i] else {
                if f.label == Label::Required {
                    issues.push(Issue::new(
                        ptr,
                        format!("{} is required ({})", f.json_name, self.type_name(f.ty)),
                    ));
                }
                continue;
            };
            let p = sr_wire::ptr_push(ptr, k);
            // JSON null = not set (google.protobuf.Value takes null as a value).
            if val.is_null()
                && !matches!(f.ty, FieldType::Message(mi) if self.messages[mi].full_name == WKT_VALUE)
            {
                continue;
            }
            if f.label == Label::Repeated {
                if let Some(entry) = self.map_entry_of(f) {
                    self.write_map(f, entry, val, &p, out, issues, depth);
                    continue;
                }
                let Value::Array(items) = val else {
                    issues.push(Issue::new(
                        &p,
                        labelled(&p, &format!("expected an array, got {}", kind_of(val))),
                    ));
                    continue;
                };
                let packable = match f.ty {
                    FieldType::Scalar(s) => s.packable(),
                    FieldType::Enum(_) => true,
                    FieldType::Message(_) => false,
                };
                let packed =
                    packable && f.packed.unwrap_or(m.syntax != Syntax::Proto2) && !items.is_empty();
                if packed {
                    let mut body = Vec::new();
                    for (j, x) in items.iter().enumerate() {
                        self.write_value(
                            f.ty,
                            x,
                            &sr_wire::ptr_index(&p, j),
                            &mut body,
                            issues,
                            depth,
                        );
                    }
                    write_key(out, f.number, 2);
                    sr_wire::write_varint(out, body.len() as u64);
                    out.extend_from_slice(&body);
                } else {
                    for (j, x) in items.iter().enumerate() {
                        write_key(out, f.number, self.wire_of(f.ty));
                        self.write_value(f.ty, x, &sr_wire::ptr_index(&p, j), out, issues, depth);
                    }
                }
                continue;
            }
            write_key(out, f.number, self.wire_of(f.ty));
            self.write_value(f.ty, val, &p, out, issues, depth);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn write_map(
        &self,
        f: &Field,
        entry: usize,
        val: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        let Value::Object(m) = val else {
            issues.push(Issue::new(
                ptr,
                labelled(
                    ptr,
                    &format!("expected an object (map), got {}", kind_of(val)),
                ),
            ));
            return;
        };
        let e = &self.messages[entry];
        let (Some(kf), Some(vf)) = (
            e.fields.iter().find(|x| x.number == 1),
            e.fields.iter().find(|x| x.number == 2),
        ) else {
            return;
        };
        for (k, x) in m.iter() {
            let p = sr_wire::ptr_push(ptr, k);
            let key_json = match kf.ty {
                FieldType::Scalar(Scalar::Bool) => match k.as_str() {
                    "true" => Value::Bool(true),
                    "false" => Value::Bool(false),
                    _ => {
                        issues.push(Issue::new(
                            &p,
                            format!("map key \"{}\" is not true or false", k),
                        ));
                        continue;
                    }
                },
                FieldType::Scalar(Scalar::String) => Value::String(k.clone()),
                _ => Value::String(k.clone()),
            };
            let mut body = Vec::new();
            write_key(&mut body, 1, self.wire_of(kf.ty));
            self.write_value(kf.ty, &key_json, &p, &mut body, issues, depth);
            if !x.is_null()
                || matches!(vf.ty, FieldType::Message(mi) if self.messages[mi].full_name == WKT_VALUE)
            {
                write_key(&mut body, 2, self.wire_of(vf.ty));
                self.write_value(vf.ty, x, &p, &mut body, issues, depth);
            }
            write_key(out, f.number, 2);
            sr_wire::write_varint(out, body.len() as u64);
            out.extend_from_slice(&body);
        }
    }

    fn wire_of(&self, t: FieldType) -> u8 {
        match t {
            FieldType::Scalar(s) => s.wire_type(),
            FieldType::Enum(_) => 0,
            FieldType::Message(_) => 2,
        }
    }

    fn type_name(&self, t: FieldType) -> String {
        match t {
            FieldType::Scalar(s) => s.name().to_string(),
            FieldType::Enum(e) => self
                .enums
                .get(e)
                .map(|e| e.full_name.clone())
                .unwrap_or_default(),
            FieldType::Message(m) => self
                .messages
                .get(m)
                .map(|m| m.full_name.clone())
                .unwrap_or_default(),
        }
    }

    fn write_value(
        &self,
        t: FieldType,
        v: &Value,
        ptr: &str,
        out: &mut Vec<u8>,
        issues: &mut Vec<Issue>,
        depth: usize,
    ) {
        let mut bad = |m: String| issues.push(Issue::new(ptr, labelled(ptr, &m)));
        match t {
            FieldType::Scalar(s) => match s {
                Scalar::Int32 | Scalar::Sint32 | Scalar::Sfixed32 => {
                    match int_in(v, i64::from(i32::MIN), i64::from(i32::MAX)) {
                        Ok(n) => match s {
                            Scalar::Int32 => sr_wire::write_varint(out, n as u64),
                            Scalar::Sint32 => sr_wire::write_zigzag(out, n),
                            _ => out.extend_from_slice(&(n as i32).to_le_bytes()),
                        },
                        Err(e) => bad(e),
                    }
                }
                Scalar::Uint32 | Scalar::Fixed32 => match int_in(v, 0, i64::from(u32::MAX)) {
                    Ok(n) => {
                        if s == Scalar::Uint32 {
                            sr_wire::write_varint(out, n as u64)
                        } else {
                            out.extend_from_slice(&(n as u32).to_le_bytes())
                        }
                    }
                    Err(e) => bad(e),
                },
                Scalar::Int64 | Scalar::Sint64 | Scalar::Sfixed64 => {
                    match int_in(v, i64::MIN, i64::MAX) {
                        Ok(n) => match s {
                            Scalar::Int64 => sr_wire::write_varint(out, n as u64),
                            Scalar::Sint64 => sr_wire::write_zigzag(out, n),
                            _ => out.extend_from_slice(&n.to_le_bytes()),
                        },
                        Err(e) => bad(e),
                    }
                }
                Scalar::Uint64 | Scalar::Fixed64 => match u64_in(v) {
                    Ok(n) => {
                        if s == Scalar::Uint64 {
                            sr_wire::write_varint(out, n)
                        } else {
                            out.extend_from_slice(&n.to_le_bytes())
                        }
                    }
                    Err(e) => bad(e),
                },
                Scalar::Bool => match v {
                    Value::Bool(b) => out.push(u8::from(*b)),
                    _ => bad(format!("expected true or false, got {}", kind_of(v))),
                },
                Scalar::Float => match float_in(v) {
                    Some(f) => out.extend_from_slice(&(f as f32).to_bits().to_le_bytes()),
                    None => bad(format!("expected a number, got {}", kind_of(v))),
                },
                Scalar::Double => match float_in(v) {
                    Some(f) => out.extend_from_slice(&f.to_bits().to_le_bytes()),
                    None => bad(format!("expected a number, got {}", kind_of(v))),
                },
                Scalar::String => match v {
                    Value::String(t) => {
                        sr_wire::write_varint(out, t.len() as u64);
                        out.extend_from_slice(t.as_bytes());
                    }
                    _ => bad(format!("expected a string, got {}", kind_of(v))),
                },
                Scalar::Bytes => match v.as_str().and_then(base64_decode) {
                    Some(b) => {
                        sr_wire::write_varint(out, b.len() as u64);
                        out.extend_from_slice(&b);
                    }
                    None => bad("expected base64 bytes".to_string()),
                },
            },
            FieldType::Enum(e) => {
                let Some(en) = self.enums.get(e) else { return };
                let n = match v {
                    Value::String(s) => en.values.iter().find(|(n, _)| n == s).map(|(_, x)| *x),
                    Value::Number(n) => n.as_i64().and_then(|n| i32::try_from(n).ok()),
                    _ => None,
                };
                match n {
                    Some(n) => sr_wire::write_varint(out, i64::from(n) as u64),
                    None => {
                        let names: Vec<&str> = en.values.iter().map(|(n, _)| n.as_str()).collect();
                        bad(match v {
                            Value::String(s) => {
                                format!("\"{}\" is not one of {}", s, names.join(", "))
                            }
                            _ => {
                                format!("expected one of {}, got {}", names.join(", "), kind_of(v))
                            }
                        })
                    }
                }
            }
            FieldType::Message(mi) => {
                let mut body = Vec::new();
                self.write_message(mi, v, ptr, &mut body, issues, depth + 1);
                sr_wire::write_varint(out, body.len() as u64);
                out.extend_from_slice(&body);
            }
        }
    }

    /// Well-known types from their JSON form into the field object the generic encoder takes.
    fn well_known_input(&self, m: &Message, v: &Value) -> Result<Option<Value>, String> {
        let obj = |pairs: Vec<(&str, Value)>| {
            let mut o = Map::new();
            for (k, x) in pairs {
                o.insert(k.to_string(), x);
            }
            Some(Value::Object(o))
        };
        Ok(match m.full_name.as_str() {
            WKT_TIMESTAMP => {
                let s = v
                    .as_str()
                    .ok_or_else(|| format!("expected an RFC 3339 timestamp, got {}", kind_of(v)))?;
                let ns = sr_wire::parse_timestamp(s, sr_wire::TimeUnit::Nanos, false)
                    .map_err(|_| format!("\"{}\" is not an RFC 3339 timestamp", s))?;
                obj(vec![
                    (
                        "seconds",
                        Value::String(ns.div_euclid(1_000_000_000).to_string()),
                    ),
                    ("nanos", Value::from(ns.rem_euclid(1_000_000_000))),
                ])
            }
            WKT_DURATION => {
                let s = v.as_str().ok_or_else(|| {
                    format!("expected a duration such as \"1.5s\", got {}", kind_of(v))
                })?;
                let (secs, nanos) = parse_duration(s)
                    .ok_or_else(|| format!("\"{}\" is not a duration such as \"1.5s\"", s))?;
                obj(vec![
                    ("seconds", Value::String(secs.to_string())),
                    ("nanos", Value::from(nanos)),
                ])
            }
            WKT_EMPTY => match v {
                Value::Object(o) if o.is_empty() => None,
                _ => return Err("expected {}".into()),
            },
            WKT_STRUCT => match v {
                Value::Object(_) => obj(vec![("fields", v.clone())]),
                _ => return Err(format!("expected an object, got {}", kind_of(v))),
            },
            WKT_LIST => match v {
                Value::Array(_) => obj(vec![("values", v.clone())]),
                _ => return Err(format!("expected an array, got {}", kind_of(v))),
            },
            WKT_VALUE => match v {
                Value::Null => obj(vec![("nullValue", Value::String("NULL_VALUE".into()))]),
                Value::Bool(_) => obj(vec![("boolValue", v.clone())]),
                Value::Number(_) => obj(vec![("numberValue", v.clone())]),
                Value::String(_) => obj(vec![("stringValue", v.clone())]),
                Value::Array(_) => obj(vec![("listValue", v.clone())]),
                Value::Object(_) => obj(vec![("structValue", v.clone())]),
            },
            WKT_FIELD_MASK => {
                let s = v
                    .as_str()
                    .ok_or_else(|| format!("expected a field mask string, got {}", kind_of(v)))?;
                let paths: Vec<Value> = s
                    .split(',')
                    .filter(|p| !p.is_empty())
                    .map(|p| Value::String(snake(p)))
                    .collect();
                obj(vec![("paths", Value::Array(paths))])
            }
            WKT_ANY => match v {
                Value::Object(o) => obj(vec![
                    (
                        "typeUrl",
                        o.get("@type")
                            .cloned()
                            .unwrap_or(Value::String(String::new())),
                    ),
                    (
                        "value",
                        o.get("value")
                            .cloned()
                            .unwrap_or(Value::String(String::new())),
                    ),
                ]),
                _ => {
                    return Err(format!(
                        "expected {{\"@type\", \"value\"}}, got {}",
                        kind_of(v)
                    ))
                }
            },
            n if is_wrapper(n) => obj(vec![("value", v.clone())]),
            _ => None,
        })
    }

    // -----------------------------------------------------------------------------------------------------
    // Template (Produce dialog)
    // -----------------------------------------------------------------------------------------------------

    /// A JSON value of message `msg` with every field (first member of each oneof) at its default.
    pub fn template(&self, msg: usize, now_ms: i64) -> Value {
        self.tpl(msg, now_ms, 0)
    }

    fn tpl(&self, msg: usize, now_ms: i64, depth: usize) -> Value {
        let Some(m) = self.messages.get(msg) else {
            return Value::Null;
        };
        match m.full_name.as_str() {
            WKT_TIMESTAMP => {
                let secs = now_ms.div_euclid(1000);
                return timestamp_text(secs, 0)
                    .map(Value::String)
                    .unwrap_or(Value::Null);
            }
            WKT_DURATION => return Value::String("0s".into()),
            WKT_STRUCT | WKT_EMPTY => return Value::Object(Map::new()),
            WKT_LIST => return Value::Array(Vec::new()),
            WKT_VALUE => return Value::Null,
            WKT_FIELD_MASK => return Value::String(String::new()),
            n if is_wrapper(n) => {
                return m
                    .fields
                    .first()
                    .map(|f| self.default_of(f.ty))
                    .unwrap_or(Value::Null)
            }
            _ => {}
        }
        let mut out = Map::new();
        let mut oneof_done: Vec<usize> = Vec::new();
        for f in &m.fields {
            if let Some(o) = f.oneof {
                if oneof_done.contains(&o) {
                    continue;
                }
                oneof_done.push(o);
            }
            let v = if f.label == Label::Repeated {
                if self.map_entry_of(f).is_some() {
                    Value::Object(Map::new())
                } else {
                    Value::Array(Vec::new())
                }
            } else {
                match f.ty {
                    FieldType::Message(mi) if depth < 6 => self.tpl(mi, now_ms, depth + 1),
                    FieldType::Message(_) => continue,
                    t => self.default_of(t),
                }
            };
            out.insert(f.json_name.clone(), v);
        }
        Value::Object(out)
    }
}

fn prefix(path: &str, e: String) -> String {
    if path.is_empty() {
        e
    } else {
        format!("{}: {}", path, e)
    }
}

fn len_prefix(r: &mut Reader<'_>) -> DResult<usize> {
    let n = r.varint()?;
    if n > r.remaining() as u64 {
        return r.fail(format!(
            "length {} is larger than the {} bytes left",
            n,
            r.remaining()
        ));
    }
    Ok(n as usize)
}

/// Skips an unknown field; groups (wire types 3/4) are skipped to their end tag.
fn skip_field(r: &mut Reader<'_>, wt: u8, number: u64, depth: usize) -> DResult<()> {
    if depth > MAX_DEPTH {
        return r.fail("groups nested too deeply");
    }
    match wt {
        0 => r.varint().map(|_| ()),
        1 => r.take(8).map(|_| ()),
        2 => {
            let n = len_prefix(r)?;
            r.take(n).map(|_| ())
        }
        5 => r.take(4).map(|_| ()),
        3 => loop {
            let key = r.varint()?;
            let (n, w) = (key >> 3, (key & 7) as u8);
            if w == 4 {
                if n != number {
                    return r.fail("mismatched end of group");
                }
                return Ok(());
            }
            skip_field(r, w, n, depth + 1)?;
        },
        _ => r.fail(format!("invalid wire type {}", wt)),
    }
}

fn write_key(out: &mut Vec<u8>, number: u32, wt: u8) {
    sr_wire::write_varint(out, (u64::from(number) << 3) | u64::from(wt));
}

fn float_json(f: f64, single: bool) -> Value {
    if f.is_nan() {
        return Value::String("NaN".into());
    }
    if f.is_infinite() {
        return Value::String(if f > 0.0 { "Infinity" } else { "-Infinity" }.into());
    }
    let f = if single {
        (f as f32).to_string().parse::<f64>().unwrap_or(f)
    } else {
        f
    };
    Number::from_f64(f)
        .map(Value::Number)
        .unwrap_or(Value::Null)
}

fn float_in(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => match s.as_str() {
            "NaN" => Some(f64::NAN),
            "Infinity" => Some(f64::INFINITY),
            "-Infinity" => Some(f64::NEG_INFINITY),
            t => t.parse::<f64>().ok(),
        },
        _ => None,
    }
}

fn int_in(v: &Value, min: i64, max: i64) -> Result<i64, String> {
    let n = match v {
        Value::Number(n) => n.as_i64().or_else(|| {
            n.as_f64()
                .filter(|f| f.fract() == 0.0 && f.abs() < 9.2e18)
                .map(|f| f as i64)
        }),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    };
    match n {
        Some(n) if n >= min && n <= max => Ok(n),
        Some(n) => Err(format!("{} is out of range ({} to {})", n, min, max)),
        None => Err(format!("expected a whole number, got {}", kind_of(v))),
    }
}

fn u64_in(v: &Value) -> Result<u64, String> {
    let n = match v {
        Value::Number(n) => n.as_u64(),
        Value::String(s) => s.trim().parse::<u64>().ok(),
        _ => None,
    };
    n.ok_or_else(|| format!("expected a whole number ≥ 0, got {}", kind_of(v)))
}

fn kind_of(v: &Value) -> &'static str {
    crate::sr_avro::kind_of(v)
}

fn labelled(ptr: &str, msg: &str) -> String {
    crate::sr_avro::labelled(ptr, msg)
}

/// "fooBar" → "foo_bar" (FieldMask paths).
fn snake(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        if c.is_ascii_uppercase() {
            out.push('_');
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(c);
        }
    }
    out
}

/// RFC 3339 with 0, 3, 6 or 9 fractional digits, as the proto3 JSON mapping prints timestamps.
fn timestamp_text(seconds: i64, nanos: i64) -> Result<String, String> {
    if !(0..1_000_000_000).contains(&nanos) {
        return Err(format!("Timestamp nanos {} out of range", nanos));
    }
    let days = seconds.div_euclid(86_400);
    let tod = seconds.rem_euclid(86_400);
    let date = sr_wire::format_date(days)
        .ok_or_else(|| format!("Timestamp seconds {} out of range", seconds))?;
    Ok(format!(
        "{}T{:02}:{:02}:{:02}{}Z",
        date,
        tod / 3600,
        (tod / 60) % 60,
        tod % 60,
        frac_digits(nanos)
    ))
}

fn frac_digits(nanos: i64) -> String {
    if nanos == 0 {
        String::new()
    } else if nanos % 1_000_000 == 0 {
        format!(".{:03}", nanos / 1_000_000)
    } else if nanos % 1_000 == 0 {
        format!(".{:06}", nanos / 1_000)
    } else {
        format!(".{:09}", nanos)
    }
}

fn duration_text(seconds: i64, nanos: i64) -> Result<String, String> {
    if nanos.abs() >= 1_000_000_000 || (seconds > 0 && nanos < 0) || (seconds < 0 && nanos > 0) {
        return Err("Duration seconds and nanos disagree".into());
    }
    let neg = seconds < 0 || nanos < 0;
    Ok(format!(
        "{}{}{}s",
        if neg { "-" } else { "" },
        seconds.unsigned_abs(),
        frac_digits(nanos.abs())
    ))
}

fn parse_duration(s: &str) -> Option<(i64, i64)> {
    let t = s.trim().strip_suffix('s')?;
    let (neg, t) = match t.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, t),
    };
    let (whole, frac) = match t.find('.') {
        Some(i) => (&t[..i], &t[i + 1..]),
        None => (t, ""),
    };
    if whole.is_empty()
        || !whole.bytes().all(|c| c.is_ascii_digit())
        || frac.len() > 9
        || !frac.bytes().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let secs: i64 = whole.parse().ok()?;
    let nanos: i64 = if frac.is_empty() {
        0
    } else {
        format!("{:0<9}", frac).parse().ok()?
    };
    Some(if neg { (-secs, -nanos) } else { (secs, nanos) })
}

#[cfg(test)]
#[path = "sr_proto_tests.rs"]
mod tests;
