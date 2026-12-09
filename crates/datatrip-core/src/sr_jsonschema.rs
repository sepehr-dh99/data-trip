//! JSON Schema for schema-registry messages. The payload after the 5-byte header is UTF-8 JSON, so decoding is
//! just parsing; this module validates values for Produce against a practical subset of JSON Schema
//! (drafts 4 – 2020-12):
//!
//! type, enum, const, properties, required, additionalProperties (boolean or schema), items (schema, or the
//! draft-4…2019 tuple form), prefixItems, minItems / maxItems, uniqueItems, minProperties / maxProperties,
//! minimum / maximum / exclusiveMinimum / exclusiveMaximum (number and draft-4 boolean forms), multipleOf,
//! minLength / maxLength, pattern (simple regular expressions: literals, ., classes, \d \w \s, anchors,
//! groups, |, * + ? {n,m}), allOf / anyOf / oneOf / not, and local $ref ("#", "#/$defs/…", "#/definitions/…").
//!
//! Every other validation keyword (format, patternProperties, dependentRequired, if / then / else,
//! propertyNames, contains, unevaluated*, remote $ref, patterns using lookaround or backreferences …) is not
//! checked: it is listed in `notes` instead, so the user knows the check is incomplete.

use crate::sr_wire::{self, Issue};
use serde_json::{Map, Number, Value};
use std::cell::Cell;

const MAX_DEPTH: usize = 48;

/// Keywords that constrain values but are not implemented here (reported as notes).
const UNCHECKED: [&str; 18] = [
    "format",
    "patternProperties",
    "dependentRequired",
    "dependentSchemas",
    "dependencies",
    "propertyNames",
    "contains",
    "minContains",
    "maxContains",
    "if",
    "then",
    "else",
    "unevaluatedProperties",
    "unevaluatedItems",
    "$dynamicRef",
    "$recursiveRef",
    "contentEncoding",
    "contentMediaType",
];

/// A parsed JSON Schema (the document itself; `$ref`s are resolved against it while validating).
#[derive(Debug, Clone, PartialEq)]
pub struct JsonSchema {
    pub root: Value,
}

/// Result of a check: problems with pointers, plus keywords that were not checked.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Report {
    pub issues: Vec<Issue>,
    pub notes: Vec<String>,
}

impl JsonSchema {
    pub fn parse(text: &str) -> Result<JsonSchema, String> {
        let root: Value = serde_json::from_str::<Value>(text)
            .map_err(|e| format!("the schema is not JSON: {}", e))?;
        if !matches!(root, Value::Object(_) | Value::Bool(_)) {
            return Err("a JSON Schema must be an object or a boolean".into());
        }
        Ok(JsonSchema { root })
    }

    /// Title (or $id) for display.
    pub fn title(&self) -> Option<String> {
        self.root
            .get("title")
            .or_else(|| self.root.get("$id"))
            .and_then(Value::as_str)
            .map(str::to_string)
    }

    pub fn validate(&self, value: &Value) -> Report {
        let mut rep = Report::default();
        self.check(&self.root, value, "", &mut rep, 0);
        rep.notes.sort();
        rep.notes.dedup();
        rep
    }

    fn note(rep: &mut Report, n: String) {
        if !rep.notes.contains(&n) {
            rep.notes.push(n);
        }
    }

    fn resolve<'a>(&'a self, r: &str) -> Option<&'a Value> {
        let path = r.strip_prefix('#')?;
        if path.is_empty() {
            return Some(&self.root);
        }
        let mut cur = &self.root;
        for token in path.strip_prefix('/')?.split('/') {
            let t = percent_decode(token)?.replace("~1", "/").replace("~0", "~");
            cur = match cur {
                Value::Object(o) => o.get(&t)?,
                Value::Array(a) => a.get(t.parse::<usize>().ok()?)?,
                _ => return None,
            };
        }
        Some(cur)
    }

    fn check(&self, schema: &Value, v: &Value, ptr: &str, rep: &mut Report, depth: usize) {
        if depth > MAX_DEPTH {
            Self::note(
                rep,
                "the schema nests $ref too deeply; deeper levels are not checked".into(),
            );
            return;
        }
        let s = match schema {
            Value::Bool(true) => return,
            Value::Bool(false) => {
                rep.issues
                    .push(Issue::new(ptr, label(ptr, "no value is allowed here")));
                return;
            }
            Value::Object(s) => s,
            _ => return,
        };
        if let Some(Value::String(r)) = s.get("$ref") {
            match self.resolve(r) {
                Some(target) => self.check(target, v, ptr, rep, depth + 1),
                None => Self::note(
                    rep,
                    format!("$ref \"{}\" is not checked (only local references are)", r),
                ),
            }
        }
        for k in s.keys() {
            if UNCHECKED.contains(&k.as_str()) {
                Self::note(rep, format!("{} is not checked here", k));
            }
        }
        if let Some(t) = s.get("type") {
            let names: Vec<&str> = match t {
                Value::String(n) => vec![n.as_str()],
                Value::Array(a) => a.iter().filter_map(Value::as_str).collect(),
                _ => Vec::new(),
            };
            if !names.is_empty() && !names.iter().any(|n| type_matches(n, v)) {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!("expected {}, got {}", names.join(" or "), json_kind(v)),
                    ),
                ));
                return;
            }
        }
        if let Some(Value::Array(options)) = s.get("enum") {
            if !options.iter().any(|o| json_eq(o, v)) {
                let shown: Vec<String> = options.iter().map(short).collect();
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!("{} is not one of {}", short(v), shown.join(", ")),
                    ),
                ));
            }
        }
        if let Some(c) = s.get("const") {
            if !json_eq(c, v) {
                rep.issues.push(Issue::new(
                    ptr,
                    label(ptr, &format!("must be {}", short(c))),
                ));
            }
        }
        match v {
            Value::Number(n) => self.check_number(s, n, ptr, rep),
            Value::String(t) => self.check_string(s, t, ptr, rep),
            Value::Array(a) => self.check_array(s, a, ptr, rep, depth),
            Value::Object(o) => self.check_object(s, o, ptr, rep, depth),
            _ => {}
        }
        if let Some(Value::Array(all)) = s.get("allOf") {
            for sub in all {
                self.check(sub, v, ptr, rep, depth + 1);
            }
        }
        if let Some(Value::Array(any)) = s.get("anyOf") {
            let ok = any.iter().any(|sub| self.passes(sub, v, ptr, rep, depth));
            if !ok {
                rep.issues.push(Issue::new(
                    ptr,
                    label(ptr, "matches none of the anyOf schemas"),
                ));
            }
        }
        if let Some(Value::Array(one)) = s.get("oneOf") {
            let n = one
                .iter()
                .filter(|sub| self.passes(sub, v, ptr, rep, depth))
                .count();
            if n != 1 {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!("must match exactly one oneOf schema (matches {})", n),
                    ),
                ));
            }
        }
        if let Some(not) = s.get("not") {
            if self.passes(not, v, ptr, rep, depth) {
                rep.issues.push(Issue::new(
                    ptr,
                    label(ptr, "must not match the \"not\" schema"),
                ));
            }
        }
    }

    /// True when `v` satisfies `sub` (its issues are discarded, its notes kept).
    fn passes(&self, sub: &Value, v: &Value, ptr: &str, rep: &mut Report, depth: usize) -> bool {
        let mut tmp = Report::default();
        self.check(sub, v, ptr, &mut tmp, depth + 1);
        for n in tmp.notes {
            Self::note(rep, n);
        }
        tmp.issues.is_empty()
    }

    fn check_number(&self, s: &Map<String, Value>, n: &Number, ptr: &str, rep: &mut Report) {
        let Some(x) = n.as_f64() else { return };
        let num = |k: &str| s.get(k).and_then(Value::as_f64);
        let flag = |k: &str| s.get(k).and_then(Value::as_bool).unwrap_or(false);
        let mut bad = |m: String| rep.issues.push(Issue::new(ptr, label(ptr, &m)));
        if let Some(min) = num("minimum") {
            if flag("exclusiveMinimum") && x <= min {
                bad(format!("must be greater than {}", fmt_num(min)));
            } else if x < min {
                bad(format!("must be at least {}", fmt_num(min)));
            }
        }
        if let Some(max) = num("maximum") {
            if flag("exclusiveMaximum") && x >= max {
                bad(format!("must be less than {}", fmt_num(max)));
            } else if x > max {
                bad(format!("must be at most {}", fmt_num(max)));
            }
        }
        if let Some(min) = num("exclusiveMinimum") {
            if x <= min {
                bad(format!("must be greater than {}", fmt_num(min)));
            }
        }
        if let Some(max) = num("exclusiveMaximum") {
            if x >= max {
                bad(format!("must be less than {}", fmt_num(max)));
            }
        }
        if let Some(m) = num("multipleOf").filter(|m| *m > 0.0) {
            let q = x / m;
            if (q - q.round()).abs() > 1e-9 * q.abs().max(1.0) {
                bad(format!("must be a multiple of {}", fmt_num(m)));
            }
        }
    }

    fn check_string(&self, s: &Map<String, Value>, t: &str, ptr: &str, rep: &mut Report) {
        let len = t.chars().count() as u64;
        if let Some(min) = s.get("minLength").and_then(Value::as_u64) {
            if len < min {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!("must be at least {} character{} long", min, plural(min)),
                    ),
                ));
            }
        }
        if let Some(max) = s.get("maxLength").and_then(Value::as_u64) {
            if len > max {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!("must be at most {} character{} long", max, plural(max)),
                    ),
                ));
            }
        }
        if let Some(Value::String(p)) = s.get("pattern") {
            match Regex::compile(p) {
                Some(re) => match re.find(t) {
                    Some(true) => {}
                    Some(false) => rep.issues.push(Issue::new(
                        ptr,
                        label(ptr, &format!("does not match the pattern {}", p)),
                    )),
                    None => Self::note(rep, format!("pattern {} is too complex to check here", p)),
                },
                None => Self::note(
                    rep,
                    format!("pattern {} is not checked here (unsupported syntax)", p),
                ),
            }
        }
    }

    fn check_array(
        &self,
        s: &Map<String, Value>,
        a: &[Value],
        ptr: &str,
        rep: &mut Report,
        depth: usize,
    ) {
        let n = a.len() as u64;
        if let Some(min) = s.get("minItems").and_then(Value::as_u64) {
            if n < min {
                rep.issues.push(Issue::new(
                    ptr,
                    label(ptr, &format!("needs at least {} item{}", min, plural(min))),
                ));
            }
        }
        if let Some(max) = s.get("maxItems").and_then(Value::as_u64) {
            if n > max {
                rep.issues.push(Issue::new(
                    ptr,
                    label(ptr, &format!("allows at most {} item{}", max, plural(max))),
                ));
            }
        }
        if s.get("uniqueItems").and_then(Value::as_bool) == Some(true) {
            for i in 0..a.len() {
                if a[..i].iter().any(|x| json_eq(x, &a[i])) {
                    rep.issues.push(Issue::new(
                        &sr_wire::ptr_index(ptr, i),
                        format!("item {} repeats an earlier item", i),
                    ));
                }
            }
        }
        // Tuple form: prefixItems (2020-12) or items as an array (older drafts); then items / additionalItems.
        let (tuple, rest) = match (s.get("prefixItems"), s.get("items")) {
            (Some(Value::Array(t)), rest) => (Some(t), rest),
            (_, Some(Value::Array(t))) => (Some(t), s.get("additionalItems")),
            (_, rest) => (None, rest),
        };
        for (i, x) in a.iter().enumerate() {
            let p = sr_wire::ptr_index(ptr, i);
            match tuple.and_then(|t| t.get(i)) {
                Some(sub) => self.check(sub, x, &p, rep, depth + 1),
                None => {
                    if let Some(sub) = rest {
                        self.check(sub, x, &p, rep, depth + 1);
                    }
                }
            }
        }
    }

    fn check_object(
        &self,
        s: &Map<String, Value>,
        o: &Map<String, Value>,
        ptr: &str,
        rep: &mut Report,
        depth: usize,
    ) {
        if let Some(Value::Array(req)) = s.get("required") {
            for r in req.iter().filter_map(Value::as_str) {
                if !o.contains_key(r) {
                    let hint = s
                        .get("properties")
                        .and_then(|p| p.get(r))
                        .and_then(|p| p.get("type"))
                        .map(|t| match t {
                            Value::String(t) => format!(" ({})", t),
                            _ => String::new(),
                        })
                        .unwrap_or_default();
                    rep.issues
                        .push(Issue::new(ptr, format!("{} is required{}", r, hint)));
                }
            }
        }
        let n = o.len() as u64;
        if let Some(min) = s.get("minProperties").and_then(Value::as_u64) {
            if n < min {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!(
                            "needs at least {} propert{}",
                            min,
                            if min == 1 { "y" } else { "ies" }
                        ),
                    ),
                ));
            }
        }
        if let Some(max) = s.get("maxProperties").and_then(Value::as_u64) {
            if n > max {
                rep.issues.push(Issue::new(
                    ptr,
                    label(
                        ptr,
                        &format!(
                            "allows at most {} propert{}",
                            max,
                            if max == 1 { "y" } else { "ies" }
                        ),
                    ),
                ));
            }
        }
        let props = s.get("properties").and_then(Value::as_object);
        let has_patterns = s.get("patternProperties").is_some();
        for (k, x) in o.iter() {
            let p = sr_wire::ptr_push(ptr, k);
            match props.and_then(|pr| pr.get(k)) {
                Some(sub) => self.check(sub, x, &p, rep, depth + 1),
                None if has_patterns => {}
                None => match s.get("additionalProperties") {
                    Some(Value::Bool(false)) => rep
                        .issues
                        .push(Issue::new(&p, format!("{} is not an allowed property", k))),
                    Some(sub @ Value::Object(_)) => self.check(sub, x, &p, rep, depth + 1),
                    _ => {}
                },
            }
        }
    }

    // -----------------------------------------------------------------------------------------------------
    // Template (Produce dialog)
    // -----------------------------------------------------------------------------------------------------

    /// A value with every declared property: `default` / `const` / first `enum` value when given, otherwise an
    /// empty value of the type (numbers at their minimum when there is one).
    pub fn template(&self) -> Value {
        self.tpl(&self.root, 0)
    }

    fn tpl(&self, schema: &Value, depth: usize) -> Value {
        let Value::Object(s) = schema else {
            return Value::Null;
        };
        if depth > 10 {
            return Value::Null;
        }
        if let Some(Value::String(r)) = s.get("$ref") {
            if let Some(t) = self.resolve(r) {
                return self.tpl(t, depth + 1);
            }
        }
        if let Some(d) = s.get("default").or_else(|| s.get("const")) {
            return d.clone();
        }
        if let Some(Value::Array(e)) = s.get("enum") {
            if let Some(first) = e.first() {
                return first.clone();
            }
        }
        for k in ["allOf", "anyOf", "oneOf"] {
            if let Some(Value::Array(subs)) = s.get(k) {
                if let Some(first) = subs.first() {
                    if s.get("type").is_none() && s.get("properties").is_none() {
                        return self.tpl(first, depth + 1);
                    }
                }
            }
        }
        let ty = match s.get("type") {
            Some(Value::String(t)) => t.clone(),
            Some(Value::Array(a)) => a
                .iter()
                .filter_map(Value::as_str)
                .find(|t| *t != "null")
                .unwrap_or("null")
                .to_string(),
            _ if s.contains_key("properties") => "object".into(),
            _ if s.contains_key("items") => "array".into(),
            _ => String::new(),
        };
        let min = s
            .get("minimum")
            .and_then(Value::as_f64)
            .filter(|m| *m > 0.0);
        match ty.as_str() {
            "object" => {
                let mut out = Map::new();
                if let Some(Value::Object(props)) = s.get("properties") {
                    for (k, sub) in props.iter() {
                        out.insert(k.clone(), self.tpl(sub, depth + 1));
                    }
                }
                Value::Object(out)
            }
            "array" => Value::Array(Vec::new()),
            "string" => Value::String(String::new()),
            "integer" => Value::from(min.map(|m| m.ceil() as i64).unwrap_or(0)),
            "number" => match min {
                Some(m) => Number::from_f64(m)
                    .map(Value::Number)
                    .unwrap_or(Value::Null),
                None => Value::from(0i64),
            },
            "boolean" => Value::Bool(false),
            _ => Value::Null,
        }
    }
}

fn plural(n: u64) -> &'static str {
    if n == 1 {
        ""
    } else {
        "s"
    }
}

fn label(ptr: &str, msg: &str) -> String {
    crate::sr_avro::labelled(ptr, msg)
}

fn fmt_num(x: f64) -> String {
    if x.fract() == 0.0 && x.abs() < 1e15 {
        format!("{}", x as i64)
    } else {
        format!("{}", x)
    }
}

fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(h, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn type_matches(name: &str, v: &Value) -> bool {
    match name {
        "null" => v.is_null(),
        "boolean" => matches!(v, Value::Bool(_)),
        "string" => matches!(v, Value::String(_)),
        "array" => matches!(v, Value::Array(_)),
        "object" => matches!(v, Value::Object(_)),
        "number" => matches!(v, Value::Number(_)),
        "integer" => match v {
            Value::Number(n) => {
                n.is_i64() || n.is_u64() || n.as_f64().is_some_and(|f| f.fract() == 0.0)
            }
            _ => false,
        },
        _ => true,
    }
}

fn json_kind(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(n) if n.is_f64() => "number",
        Value::Number(_) => "integer",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

/// JSON equality with 1 == 1.0.
fn json_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => match (x.as_i64(), y.as_i64()) {
            (Some(i), Some(j)) => i == j,
            _ => match (x.as_u64(), y.as_u64()) {
                (Some(i), Some(j)) => i == j,
                _ => x.as_f64() == y.as_f64(),
            },
        },
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| json_eq(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(k, p)| y.get(k).is_some_and(|q| json_eq(p, q)))
        }
        _ => a == b,
    }
}

fn short(v: &Value) -> String {
    let t = v.to_string();
    if t.chars().count() > 40 {
        format!("{}…", t.chars().take(40).collect::<String>())
    } else {
        t
    }
}

// ---------------------------------------------------------------------------------------------------------
// A small backtracking regular-expression matcher for `pattern` (unanchored search, ECMA-262 subset).
// ---------------------------------------------------------------------------------------------------------

#[derive(Debug, Clone)]
enum Node {
    Char(char),
    Any,
    Class(Vec<(char, char)>, bool),
    Start,
    End,
    Group(Vec<Vec<Node>>),
    Repeat(Box<Node>, usize, Option<usize>),
}

/// Steps allowed per match attempt; beyond it the pattern counts as too complex (a note, not an error).
const REGEX_BUDGET: usize = 200_000;

pub struct Regex {
    alts: Vec<Vec<Node>>,
}

impl Regex {
    /// None for syntax this matcher does not support (lookaround, backreferences, lazy quantifiers, \b …).
    pub fn compile(p: &str) -> Option<Regex> {
        let chars: Vec<char> = p.chars().collect();
        let mut i = 0;
        let alts = parse_alts(&chars, &mut i, 0)?;
        if i != chars.len() {
            return None;
        }
        Some(Regex { alts })
    }

    /// Some(matched) anywhere in `text`, or None when the step budget ran out.
    pub fn find(&self, text: &str) -> Option<bool> {
        let t: Vec<char> = text.chars().collect();
        let budget = Cell::new(REGEX_BUDGET);
        for start in 0..=t.len() {
            for alt in &self.alts {
                match match_seq(alt, &t, start, &budget, &mut |_| Ok(true)) {
                    Ok(true) => return Some(true),
                    Ok(false) => {}
                    Err(()) => return None,
                }
            }
        }
        Some(false)
    }
}

fn parse_alts(c: &[char], i: &mut usize, depth: usize) -> Option<Vec<Vec<Node>>> {
    if depth > 20 {
        return None;
    }
    let mut alts = vec![Vec::new()];
    while *i < c.len() {
        match c[*i] {
            '|' => {
                *i += 1;
                alts.push(Vec::new());
            }
            ')' => break,
            _ => {
                let atom = parse_atom(c, i, depth)?;
                let atom = parse_quant(c, i, atom)?;
                alts.last_mut()?.push(atom);
            }
        }
    }
    Some(alts)
}

fn parse_quant(c: &[char], i: &mut usize, atom: Node) -> Option<Node> {
    let (min, max) = match c.get(*i) {
        Some('*') => (0, None),
        Some('+') => (1, None),
        Some('?') => (0, Some(1)),
        Some('{') => {
            let close = c[*i..].iter().position(|x| *x == '}')? + *i;
            let body: String = c[*i + 1..close].iter().collect();
            let (a, b) = match body.split_once(',') {
                Some((a, b)) => (
                    a.trim().parse().ok()?,
                    if b.trim().is_empty() {
                        None
                    } else {
                        Some(b.trim().parse().ok()?)
                    },
                ),
                None => {
                    let n: usize = body.trim().parse().ok()?;
                    (n, Some(n))
                }
            };
            if a > 1000 || b.is_some_and(|b| b < a || b > 1000) {
                return None;
            }
            *i = close;
            (a, b)
        }
        _ => return Some(atom),
    };
    *i += 1;
    // Lazy / possessive quantifiers and quantified anchors are not supported.
    if matches!(c.get(*i), Some('?') | Some('+')) || matches!(atom, Node::Start | Node::End) {
        return None;
    }
    Some(Node::Repeat(Box::new(atom), min, max))
}

fn class_escape(e: char) -> Option<(Vec<(char, char)>, bool)> {
    let digit = vec![('0', '9')];
    let word = vec![('a', 'z'), ('A', 'Z'), ('0', '9'), ('_', '_')];
    let space = vec![
        (' ', ' '),
        ('\t', '\r'),
        ('\u{a0}', '\u{a0}'),
        ('\u{2028}', '\u{2029}'),
        ('\u{feff}', '\u{feff}'),
    ];
    Some(match e {
        'd' => (digit, false),
        'D' => (digit, true),
        'w' => (word, false),
        'W' => (word, true),
        's' => (space, false),
        'S' => (space, true),
        _ => return None,
    })
}

fn literal_escape(e: char) -> Option<char> {
    match e {
        'n' => Some('\n'),
        't' => Some('\t'),
        'r' => Some('\r'),
        'f' => Some('\u{c}'),
        'v' => Some('\u{b}'),
        '0' => Some('\0'),
        c if c.is_ascii_punctuation() => Some(c),
        _ => None,
    }
}

fn parse_atom(c: &[char], i: &mut usize, depth: usize) -> Option<Node> {
    let ch = c[*i];
    *i += 1;
    Some(match ch {
        '.' => Node::Any,
        '^' => Node::Start,
        '$' => Node::End,
        '(' => {
            if c.get(*i) == Some(&'?') {
                if c.get(*i + 1) == Some(&':') {
                    *i += 2;
                } else {
                    return None;
                }
            }
            let alts = parse_alts(c, i, depth + 1)?;
            if c.get(*i) != Some(&')') {
                return None;
            }
            *i += 1;
            Node::Group(alts)
        }
        '[' => {
            let neg = c.get(*i) == Some(&'^');
            if neg {
                *i += 1;
            }
            let mut ranges: Vec<(char, char)> = Vec::new();
            let mut first = true;
            loop {
                let x = *c.get(*i)?;
                *i += 1;
                if x == ']' && !first {
                    break;
                }
                first = false;
                let lo = if x == '\\' {
                    let e = *c.get(*i)?;
                    *i += 1;
                    if let Some((r, n)) = class_escape(e) {
                        if n {
                            return None; // negated shorthand inside a class
                        }
                        ranges.extend(r);
                        continue;
                    }
                    literal_escape(e)?
                } else {
                    x
                };
                if c.get(*i) == Some(&'-') && c.get(*i + 1).is_some_and(|n| *n != ']') {
                    *i += 1;
                    let mut hi = c[*i];
                    *i += 1;
                    if hi == '\\' {
                        hi = literal_escape(*c.get(*i)?)?;
                        *i += 1;
                    }
                    if hi < lo {
                        return None;
                    }
                    ranges.push((lo, hi));
                } else {
                    ranges.push((lo, lo));
                }
            }
            Node::Class(ranges, neg)
        }
        '\\' => {
            let e = *c.get(*i)?;
            *i += 1;
            if let Some((r, n)) = class_escape(e) {
                Node::Class(r, n)
            } else {
                Node::Char(literal_escape(e)?)
            }
        }
        '*' | '+' | '?' | '{' | ')' => return None,
        other => Node::Char(other),
    })
}

/// Ok(matched), or Err(()) when the step budget is spent.
type Step = Result<bool, ()>;

fn tick(budget: &Cell<usize>) -> Result<(), ()> {
    let n = budget.get();
    if n == 0 {
        return Err(());
    }
    budget.set(n - 1);
    Ok(())
}

/// Matches `seq` at `pos`, then calls `k` with the end position (continuation-passing backtracking).
fn match_seq(
    seq: &[Node],
    t: &[char],
    pos: usize,
    budget: &Cell<usize>,
    k: &mut dyn FnMut(usize) -> Step,
) -> Step {
    tick(budget)?;
    match seq.split_first() {
        None => k(pos),
        Some((Node::Repeat(node, min, max), rest)) => {
            match_repeat(node, *min, *max, 0, rest, t, pos, budget, k)
        }
        Some((first, rest)) => match_one(first, t, pos, budget, &mut |next| {
            match_seq(rest, t, next, budget, k)
        }),
    }
}

/// Greedy repetition: one more repetition first (only when it consumes input), then the rest.
#[allow(clippy::too_many_arguments)]
fn match_repeat(
    node: &Node,
    min: usize,
    max: Option<usize>,
    count: usize,
    rest: &[Node],
    t: &[char],
    pos: usize,
    budget: &Cell<usize>,
    k: &mut dyn FnMut(usize) -> Step,
) -> Step {
    tick(budget)?;
    if max.is_none_or(|m| count < m) {
        let more = match_one(node, t, pos, budget, &mut |next| {
            if next == pos {
                // An empty repetition satisfies the remaining minimum.
                return Ok(false);
            }
            match_repeat(node, min, max, count + 1, rest, t, next, budget, k)
        })?;
        if more {
            return Ok(true);
        }
    }
    if count >= min || node_can_be_empty(node) {
        return match_seq(rest, t, pos, budget, k);
    }
    Ok(false)
}

fn node_can_be_empty(node: &Node) -> bool {
    match node {
        Node::Start | Node::End => true,
        Node::Repeat(n, min, _) => *min == 0 || node_can_be_empty(n),
        Node::Group(alts) => alts.iter().any(|a| a.iter().all(node_can_be_empty)),
        _ => false,
    }
}

/// Matches a single node at `pos`, calling `k` for each possible end.
fn match_one(
    node: &Node,
    t: &[char],
    pos: usize,
    budget: &Cell<usize>,
    k: &mut dyn FnMut(usize) -> Step,
) -> Step {
    tick(budget)?;
    match node {
        Node::Char(c) if t.get(pos) == Some(c) => k(pos + 1),
        Node::Any if t.get(pos).is_some_and(|c| *c != '\n' && *c != '\r') => k(pos + 1),
        Node::Class(ranges, neg)
            if t.get(pos)
                .is_some_and(|c| ranges.iter().any(|(lo, hi)| c >= lo && c <= hi) != *neg) =>
        {
            k(pos + 1)
        }
        Node::Start if pos == 0 => k(pos),
        Node::End if pos == t.len() => k(pos),
        Node::Group(alts) => {
            for alt in alts {
                if match_seq(alt, t, pos, budget, k)? {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        Node::Repeat(n, min, max) => match_repeat(n, *min, *max, 0, &[], t, pos, budget, k),
        _ => Ok(false),
    }
}

#[cfg(test)]
#[path = "sr_jsonschema_tests.rs"]
mod tests;
