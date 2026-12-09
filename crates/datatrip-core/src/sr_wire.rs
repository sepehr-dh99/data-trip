//! Schema-registry wire helpers shared by the Avro, Protobuf and JSON Schema codecs: how a registry-encoded
//! Kafka record is framed (Confluent magic byte + 4-byte id, Apicurio 8-byte global id, Apicurio id headers),
//! varints, base64, temporal text and big decimals.
//!
//! Pure `std` code: no I/O, no allocation driven by untrusted lengths (every length is checked against the
//! bytes that are actually there), so malformed input returns an error and never panics.

use std::fmt;

/// Nesting limit for decoding and encoding (records in records, arrays of arrays…).
pub const MAX_DEPTH: usize = 64;
/// Upper bound on decoded items (array / map entries, repeated fields) per message: zero-byte items such as
/// Avro `null` would otherwise let a few bytes claim billions of entries.
pub const MAX_ITEMS: usize = 1_000_000;

/// Where and why decoding stopped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodeError {
    /// Byte offset in the decoded body.
    pub offset: usize,
    pub message: String,
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} (at byte {})", self.message, self.offset)
    }
}

pub type DResult<T> = Result<T, DecodeError>;

/// Cursor over untrusted bytes.
pub struct Reader<'a> {
    buf: &'a [u8],
    pos: usize,
    /// Offset of `buf` in the whole body (nested Protobuf messages), for error positions.
    base: usize,
    /// Items decoded so far (checked against `MAX_ITEMS`).
    items: usize,
}

impl<'a> Reader<'a> {
    pub fn new(buf: &'a [u8]) -> Self {
        Reader {
            buf,
            pos: 0,
            base: 0,
            items: 0,
        }
    }

    pub fn pos(&self) -> usize {
        self.pos
    }

    /// A reader over the next `n` bytes (a nested message); hand it back with `absorb` when done so the
    /// item budget stays shared.
    pub fn child(&mut self, n: usize) -> DResult<Reader<'a>> {
        let start = self.pos;
        let buf = self.take(n)?;
        Ok(Reader {
            buf,
            pos: 0,
            base: self.base + start,
            items: self.items,
        })
    }

    pub fn absorb(&mut self, child: &Reader<'_>) {
        self.items = self.items.max(child.items);
    }

    pub fn remaining(&self) -> usize {
        self.buf.len() - self.pos
    }

    pub fn at_end(&self) -> bool {
        self.pos >= self.buf.len()
    }

    pub fn fail<T>(&self, message: impl Into<String>) -> DResult<T> {
        Err(DecodeError {
            offset: self.base + self.pos,
            message: message.into(),
        })
    }

    /// Counts `n` more decoded items.
    pub fn count_items(&mut self, n: u64) -> DResult<()> {
        let total = (self.items as u64).saturating_add(n);
        if total > MAX_ITEMS as u64 {
            return self.fail(format!("more than {} items in one message", MAX_ITEMS));
        }
        self.items = total as usize;
        Ok(())
    }

    pub fn byte(&mut self) -> DResult<u8> {
        match self.buf.get(self.pos) {
            Some(b) => {
                self.pos += 1;
                Ok(*b)
            }
            None => self.fail("unexpected end of data"),
        }
    }

    pub fn take(&mut self, n: usize) -> DResult<&'a [u8]> {
        if n > self.remaining() {
            return self.fail(format!(
                "unexpected end of data (needs {} bytes, {} left)",
                n,
                self.remaining()
            ));
        }
        let out = &self.buf[self.pos..self.pos + n];
        self.pos += n;
        Ok(out)
    }

    /// Base-128 varint, at most 10 bytes.
    pub fn varint(&mut self) -> DResult<u64> {
        let start = self.pos;
        let mut out: u64 = 0;
        for i in 0..10 {
            let b = match self.buf.get(self.pos) {
                Some(b) => *b,
                None => {
                    self.pos = start;
                    return self.fail("unexpected end of data inside a varint");
                }
            };
            self.pos += 1;
            if i == 9 && b > 1 {
                self.pos = start;
                return self.fail("varint is longer than 64 bits");
            }
            out |= u64::from(b & 0x7f) << (7 * i);
            if b & 0x80 == 0 {
                return Ok(out);
            }
        }
        self.pos = start;
        self.fail("varint is longer than 10 bytes")
    }

    /// Zig-zag varint (Avro int/long, protobuf sint, Confluent message indexes).
    pub fn zigzag(&mut self) -> DResult<i64> {
        Ok(zigzag_decode(self.varint()?))
    }

    pub fn fixed32(&mut self) -> DResult<u32> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    pub fn fixed64(&mut self) -> DResult<u64> {
        let b = self.take(8)?;
        let mut a = [0u8; 8];
        a.copy_from_slice(b);
        Ok(u64::from_le_bytes(a))
    }
}

pub fn zigzag_encode(v: i64) -> u64 {
    ((v << 1) ^ (v >> 63)) as u64
}

pub fn zigzag_decode(v: u64) -> i64 {
    ((v >> 1) as i64) ^ -((v & 1) as i64)
}

pub fn write_varint(out: &mut Vec<u8>, mut v: u64) {
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(b);
            return;
        }
        out.push(b | 0x80);
    }
}

pub fn write_zigzag(out: &mut Vec<u8>, v: i64) {
    write_varint(out, zigzag_encode(v));
}

// ---------------------------------------------------------------------------------------------------------
// base64 (RFC 4648; decoding also takes the URL-safe alphabet and missing padding)
// ---------------------------------------------------------------------------------------------------------

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64_encode(data: &[u8]) -> String {
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        out.push(B64[(b0 >> 2) as usize] as char);
        out.push(B64[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn b64_value(c: u8) -> Option<u8> {
    match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

pub fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let t = text.trim_end_matches('=');
    let bytes = t.as_bytes();
    if bytes.len() % 4 == 1 || text.len() - t.len() > 2 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for &c in bytes {
        acc = (acc << 6) | u32::from(b64_value(c)?);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    // Leftover bits must be zero (canonical encoding).
    if acc != 0 {
        return None;
    }
    Some(out)
}

// ---------------------------------------------------------------------------------------------------------
// Dates and times (proleptic Gregorian, UTC)
// ---------------------------------------------------------------------------------------------------------

/// Days since 1970-01-01 → (year, month, day). Howard Hinnant's algorithm.
pub fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// (year, month, day) → days since 1970-01-01.
pub fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let m = i64::from(m);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn days_in_month(y: i64, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 {
                29
            } else {
                28
            }
        }
    }
}

/// Resolution of a temporal value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TimeUnit {
    Millis,
    Micros,
    Nanos,
}

impl TimeUnit {
    pub fn per_second(self) -> i64 {
        match self {
            TimeUnit::Millis => 1_000,
            TimeUnit::Micros => 1_000_000,
            TimeUnit::Nanos => 1_000_000_000,
        }
    }

    pub fn digits(self) -> usize {
        match self {
            TimeUnit::Millis => 3,
            TimeUnit::Micros => 6,
            TimeUnit::Nanos => 9,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            TimeUnit::Millis => "milliseconds",
            TimeUnit::Micros => "microseconds",
            TimeUnit::Nanos => "nanoseconds",
        }
    }
}

/// "2026-12-08" for days since the epoch; None outside years 1–9999.
pub fn format_date(days: i64) -> Option<String> {
    if !(-719_162..=2_932_896).contains(&days) {
        return None;
    }
    let (y, m, d) = civil_from_days(days);
    Some(format!("{:04}-{:02}-{:02}", y, m, d))
}

/// "14:02:11.198" for a time of day in `unit` since midnight; None when out of range.
pub fn format_time(value: i64, unit: TimeUnit) -> Option<String> {
    let per = unit.per_second();
    if value < 0 || value >= 86_400 * per {
        return None;
    }
    let secs = value / per;
    let frac = value % per;
    Some(format!(
        "{:02}:{:02}:{:02}.{:0width$}",
        secs / 3600,
        (secs / 60) % 60,
        secs % 60,
        frac,
        width = unit.digits()
    ))
}

/// "2026-12-08T14:02:11.198Z" (`utc`) or without the zone (local timestamps).
pub fn format_timestamp(value: i64, unit: TimeUnit, utc: bool) -> Option<String> {
    let per_day = 86_400 * unit.per_second();
    let days = value.div_euclid(per_day);
    let rest = value.rem_euclid(per_day);
    let date = format_date(days)?;
    let time = format_time(rest, unit)?;
    Some(format!("{}T{}{}", date, time, if utc { "Z" } else { "" }))
}

fn digits(s: &[u8]) -> Option<i64> {
    if s.is_empty() || s.len() > 9 || !s.iter().all(u8::is_ascii_digit) {
        return None;
    }
    let mut v: i64 = 0;
    for c in s {
        v = v * 10 + i64::from(c - b'0');
    }
    Some(v)
}

/// "YYYY-MM-DD" → days since the epoch.
pub fn parse_date(text: &str) -> Option<i64> {
    let b = text.trim().as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let y = digits(&b[0..4])?;
    let m = digits(&b[5..7])? as u32;
    let d = digits(&b[8..10])? as u32;
    if !(1..=12).contains(&m) || d == 0 || d > days_in_month(y, m) {
        return None;
    }
    Some(days_from_civil(y, m, d))
}

/// Why a temporal text was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TimeError {
    Format,
    TooPrecise(usize),
    Zone,
}

/// "HH:MM[:SS[.fff]]" → value in `unit` since midnight.
pub fn parse_time(text: &str, unit: TimeUnit) -> Result<i64, TimeError> {
    let b = text.trim().as_bytes();
    if b.len() < 5 || b[2] != b':' {
        return Err(TimeError::Format);
    }
    let h = digits(&b[0..2]).ok_or(TimeError::Format)?;
    let mi = digits(&b[3..5]).ok_or(TimeError::Format)?;
    let mut s = 0;
    let mut frac: i64 = 0;
    let rest = &b[5..];
    if !rest.is_empty() {
        if rest.len() < 3 || rest[0] != b':' {
            return Err(TimeError::Format);
        }
        s = digits(&rest[1..3]).ok_or(TimeError::Format)?;
        let tail = &rest[3..];
        if !tail.is_empty() {
            if tail[0] != b'.' {
                return Err(TimeError::Format);
            }
            frac = parse_fraction(&tail[1..], unit)?;
        }
    }
    if h > 23 || mi > 59 || s > 59 {
        return Err(TimeError::Format);
    }
    Ok((h * 3600 + mi * 60 + s) * unit.per_second() + frac)
}

/// Fractional-second digits → count of `unit`; extra non-zero digits are refused.
fn parse_fraction(f: &[u8], unit: TimeUnit) -> Result<i64, TimeError> {
    if f.is_empty() || f.len() > 12 || !f.iter().all(u8::is_ascii_digit) {
        return Err(TimeError::Format);
    }
    let want = unit.digits();
    if f.len() > want && f[want..].iter().any(|c| *c != b'0') {
        return Err(TimeError::TooPrecise(f.len()));
    }
    let mut v: i64 = 0;
    for i in 0..want {
        v = v * 10 + f.get(i).map(|c| i64::from(c - b'0')).unwrap_or(0);
    }
    Ok(v)
}

/// RFC 3339 / ISO 8601 date-time → value in `unit` since the epoch. A missing zone means UTC; `local`
/// (Avro local-timestamp-*) refuses an explicit offset other than "Z".
pub fn parse_timestamp(text: &str, unit: TimeUnit, local: bool) -> Result<i64, TimeError> {
    let t = text.trim();
    if t.len() < 16 {
        return Err(TimeError::Format);
    }
    let days = parse_date(&t[..10]).ok_or(TimeError::Format)?;
    let sep = t.as_bytes()[10];
    if sep != b'T' && sep != b't' && sep != b' ' {
        return Err(TimeError::Format);
    }
    let rest = &t[11..];
    // Split off the zone: Z, +hh:mm, -hh:mm, +hhmm.
    let (time_part, offset_secs) =
        if let Some(p) = rest.strip_suffix('Z').or(rest.strip_suffix('z')) {
            (p, 0i64)
        } else if let Some(i) = rest.rfind(['+', '-']) {
            if local {
                return Err(TimeError::Zone);
            }
            let z = &rest.as_bytes()[i + 1..];
            let (zh, zm) = match z.len() {
                5 if z[2] == b':' => (digits(&z[0..2]), digits(&z[3..5])),
                4 => (digits(&z[0..2]), digits(&z[2..4])),
                2 => (digits(z), Some(0)),
                _ => (None, None),
            };
            let (zh, zm) = (zh.ok_or(TimeError::Format)?, zm.ok_or(TimeError::Format)?);
            if zh > 23 || zm > 59 {
                return Err(TimeError::Format);
            }
            let sign = if rest.as_bytes()[i] == b'-' { -1 } else { 1 };
            (&rest[..i], sign * (zh * 3600 + zm * 60))
        } else {
            (rest, 0)
        };
    let tod = parse_time(time_part, unit)?;
    let per = unit.per_second();
    days.checked_mul(86_400 * per)
        .and_then(|v| v.checked_add(tod))
        .and_then(|v| v.checked_sub(offset_secs * per))
        .ok_or(TimeError::Format)
}

// ---------------------------------------------------------------------------------------------------------
// Decimals: two's-complement big-endian unscaled integers (Avro decimal) ↔ text
// ---------------------------------------------------------------------------------------------------------

/// Magnitude bytes (big-endian, unsigned) → decimal digits.
fn magnitude_to_digits(mag: &[u8]) -> String {
    // Base 1e9 limbs, little-endian.
    let mut limbs: Vec<u32> = vec![0];
    for &b in mag {
        let mut carry = u64::from(b);
        for l in limbs.iter_mut() {
            let v = u64::from(*l) * 256 + carry;
            *l = (v % 1_000_000_000) as u32;
            carry = v / 1_000_000_000;
        }
        while carry > 0 {
            limbs.push((carry % 1_000_000_000) as u32);
            carry /= 1_000_000_000;
        }
    }
    let mut out = limbs.last().map(|l| l.to_string()).unwrap_or_default();
    for l in limbs.iter().rev().skip(1) {
        out.push_str(&format!("{:09}", l));
    }
    out
}

/// Two's-complement big-endian bytes with `scale` → "-123.45". Empty bytes are zero.
pub fn decimal_text(bytes: &[u8], scale: u32) -> String {
    let negative = bytes.first().is_some_and(|b| b & 0x80 != 0);
    let mag: Vec<u8> = if negative {
        // Negate: invert and add one.
        let mut v: Vec<u8> = bytes.iter().map(|b| !b).collect();
        for b in v.iter_mut().rev() {
            let (n, overflow) = b.overflowing_add(1);
            *b = n;
            if !overflow {
                break;
            }
        }
        // -2^(8n-1) inverts to 0x7f.. + 1 = 0x80..: still the right magnitude.
        v
    } else {
        bytes.to_vec()
    };
    let digits = magnitude_to_digits(&mag);
    let scale = scale as usize;
    let mut text = if scale == 0 {
        digits
    } else {
        let padded = if digits.len() <= scale {
            format!("{}{}", "0".repeat(scale + 1 - digits.len()), digits)
        } else {
            digits
        };
        let (i, f) = padded.split_at(padded.len() - scale);
        format!("{}.{}", i, f)
    };
    if negative && text.bytes().any(|c| c != b'0' && c != b'.') {
        text.insert(0, '-');
    }
    text
}

/// Why a decimal value does not fit its declaration.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecimalError {
    /// Not a decimal number.
    Syntax,
    /// More fractional digits than the scale (count given).
    Scale(usize),
    /// More integer digits than precision − scale (count given).
    Precision(usize),
}

/// Decimal text (also "1.5e3") → (negative, unscaled digit string without leading zeros).
fn unscaled_digits(text: &str, precision: u32, scale: u32) -> Result<(bool, String), DecimalError> {
    let t = text.trim();
    let (negative, body) = match t.as_bytes().first() {
        Some(b'-') => (true, &t[1..]),
        Some(b'+') => (false, &t[1..]),
        _ => (false, t),
    };
    let (mantissa, exp) = match body.find(['e', 'E']) {
        Some(i) => {
            let e: i64 = body[i + 1..].parse().map_err(|_| DecimalError::Syntax)?;
            (&body[..i], e)
        }
        None => (body, 0),
    };
    let (int_part, frac_part) = match mantissa.find('.') {
        Some(i) => (&mantissa[..i], &mantissa[i + 1..]),
        None => (mantissa, ""),
    };
    if (int_part.is_empty() && frac_part.is_empty())
        || !int_part.bytes().all(|c| c.is_ascii_digit())
        || !frac_part.bytes().all(|c| c.is_ascii_digit())
        || exp.abs() > 1000
    {
        return Err(DecimalError::Syntax);
    }
    // All digits, and where the point is (number of fractional digits).
    let mut all = format!("{}{}", int_part, frac_part);
    let mut frac = frac_part.len() as i64 - exp;
    if frac < 0 {
        all.push_str(&"0".repeat((-frac) as usize));
        frac = 0;
    }
    // Trailing zeros beyond the scale carry no information.
    while frac > i64::from(scale) && all.ends_with('0') {
        all.pop();
        frac -= 1;
    }
    if frac > i64::from(scale) {
        return Err(DecimalError::Scale(frac as usize));
    }
    all.push_str(&"0".repeat((i64::from(scale) - frac) as usize));
    let trimmed = all.trim_start_matches('0');
    let digits = if trimmed.is_empty() { "0" } else { trimmed };
    if digits != "0" && digits.len() > precision as usize {
        let int_digits = digits.len().saturating_sub(scale as usize);
        return Err(DecimalError::Precision(int_digits));
    }
    Ok((negative && digits != "0", digits.to_string()))
}

/// Decimal text → minimal two's-complement big-endian bytes of the unscaled value.
pub fn decimal_bytes(text: &str, precision: u32, scale: u32) -> Result<Vec<u8>, DecimalError> {
    let (negative, digits) = unscaled_digits(text, precision, scale)?;
    // Decimal digits → big-endian magnitude bytes.
    let mut mag: Vec<u8> = vec![0];
    for c in digits.bytes() {
        let mut carry = u32::from(c - b'0');
        for b in mag.iter_mut().rev() {
            let v = u32::from(*b) * 10 + carry;
            *b = (v & 0xff) as u8;
            carry = v >> 8;
        }
        while carry > 0 {
            mag.insert(0, (carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    while mag.len() > 1 && mag[0] == 0 {
        mag.remove(0);
    }
    if !negative {
        if mag[0] & 0x80 != 0 {
            mag.insert(0, 0);
        }
        return Ok(mag);
    }
    // Room for the sign: -2^(8n-1) fits n bytes, anything larger in magnitude needs one more.
    let exactly_min = mag[0] == 0x80 && mag[1..].iter().all(|b| *b == 0);
    if mag[0] & 0x80 != 0 && !exactly_min {
        mag.insert(0, 0);
    }
    let mut v: Vec<u8> = mag.iter().map(|b| !b).collect();
    for b in v.iter_mut().rev() {
        let (n, overflow) = b.overflowing_add(1);
        *b = n;
        if !overflow {
            break;
        }
    }
    Ok(v)
}

/// Sign-extends two's-complement bytes to exactly `size` bytes (Avro fixed decimals); None if too long.
pub fn sign_extend(bytes: &[u8], size: usize) -> Option<Vec<u8>> {
    if bytes.len() > size {
        return None;
    }
    let fill = if bytes.first().is_some_and(|b| b & 0x80 != 0) {
        0xff
    } else {
        0
    };
    let mut out = vec![fill; size - bytes.len()];
    out.extend_from_slice(bytes);
    Some(out)
}

/// Largest number of integer digits a decimal(precision, scale) in `size` bytes can hold.
pub fn fixed_decimal_max_precision(size: usize) -> u32 {
    // floor(log10(2^(8*size-1) - 1))
    if size == 0 {
        return 0;
    }
    ((8 * size - 1) as f64 * std::f64::consts::LOG10_2).floor() as u32
}

// ---------------------------------------------------------------------------------------------------------
// JSON pointers (RFC 6901)
// ---------------------------------------------------------------------------------------------------------

pub fn ptr_push(base: &str, token: &str) -> String {
    format!("{}/{}", base, token.replace('~', "~0").replace('/', "~1"))
}

pub fn ptr_index(base: &str, i: usize) -> String {
    format!("{}/{}", base, i)
}

/// One problem found while checking a JSON value against a schema.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Issue {
    /// JSON pointer of the offending value ("" = the whole document).
    pub pointer: String,
    pub message: String,
}

impl Issue {
    pub fn new(pointer: &str, message: impl Into<String>) -> Self {
        Issue {
            pointer: pointer.to_string(),
            message: message.into(),
        }
    }
}

/// Last token of a JSON pointer, unescaped ("" for the root).
pub fn ptr_leaf(pointer: &str) -> String {
    pointer
        .rsplit('/')
        .next()
        .unwrap_or("")
        .replace("~1", "/")
        .replace("~0", "~")
}

// ---------------------------------------------------------------------------------------------------------
// Framing
// ---------------------------------------------------------------------------------------------------------

/// How the schema id of a record was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Framing {
    /// 0x00 + 4-byte big-endian schema id (Confluent; Apicurio with the legacy 4-byte id handler).
    Confluent,
    /// 0x00 + 8-byte big-endian global id (Apicurio serializers' default).
    Apicurio,
    /// The id travels in a record header (`apicurio.value.globalId` …); the payload is the bare body.
    Header,
}

impl Framing {
    pub fn name(self) -> &'static str {
        match self {
            Framing::Confluent => "confluent",
            Framing::Apicurio => "apicurio",
            Framing::Header => "header",
        }
    }
}

/// A registry-encoded payload split into its id and body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Framed<'a> {
    pub framing: Framing,
    pub id: i64,
    /// Header name the id came from (Framing::Header).
    pub header: Option<String>,
    /// Bytes before the body (5, 9 or 0).
    pub prefix_len: usize,
    pub body: &'a [u8],
}

/// Id carried in an Apicurio header for the key or the value: `apicurio.<key|value>.globalId` (or `.contentId`),
/// an 8-byte big-endian long (some clients write the number as text).
pub fn header_id<'h>(
    headers: impl IntoIterator<Item = (&'h str, Option<&'h [u8]>)>,
    is_key: bool,
) -> Option<(String, i64)> {
    let part = if is_key { "key" } else { "value" };
    let wanted = [
        format!("apicurio.{}.globalId", part),
        format!("apicurio.{}.contentId", part),
    ];
    let mut found: Option<(String, i64)> = None;
    for (name, value) in headers {
        let Some(rank) = wanted.iter().position(|w| w == name) else {
            continue;
        };
        let Some(v) = value else { continue };
        let id = if v.len() == 8 {
            let mut a = [0u8; 8];
            a.copy_from_slice(v);
            Some(i64::from_be_bytes(a))
        } else if v.len() == 4 {
            Some(i64::from(i32::from_be_bytes([v[0], v[1], v[2], v[3]])))
        } else {
            std::str::from_utf8(v)
                .ok()
                .and_then(|s| s.trim().parse::<i64>().ok())
        };
        if let Some(id) = id.filter(|i| *i > 0) {
            // globalId wins over contentId.
            if found
                .as_ref()
                .is_none_or(|(n, _)| rank == 0 && n != &wanted[0])
            {
                found = Some((name.to_string(), id));
            }
        }
    }
    found
}

/// Recognises a registry-encoded payload. `header` = an id found by `header_id` (the payload is then the body).
/// Otherwise the payload must start with the magic byte 0x00 and hold at least the id: 0x00 + 4 bytes
/// (Confluent), or 0x00 + 8 bytes when the 4 bytes after the magic byte are all zero (an Apicurio 8-byte global
/// id: Confluent ids start at 1, so a 4-byte id of 0 never occurs).
pub fn detect(payload: &[u8], header: Option<(String, i64)>) -> Option<Framed<'_>> {
    if let Some((name, id)) = header {
        return Some(Framed {
            framing: Framing::Header,
            id,
            header: Some(name),
            prefix_len: 0,
            body: payload,
        });
    }
    if payload.len() < 5 || payload[0] != 0 {
        return None;
    }
    if payload[1..5] == [0, 0, 0, 0] {
        if payload.len() < 9 {
            return None;
        }
        let mut a = [0u8; 8];
        a.copy_from_slice(&payload[1..9]);
        let id = i64::from_be_bytes(a);
        if id <= 0 {
            return None;
        }
        return Some(Framed {
            framing: Framing::Apicurio,
            id,
            header: None,
            prefix_len: 9,
            body: &payload[9..],
        });
    }
    let id = u32::from_be_bytes([payload[1], payload[2], payload[3], payload[4]]);
    Some(Framed {
        framing: Framing::Confluent,
        id: i64::from(id),
        header: None,
        prefix_len: 5,
        body: &payload[5..],
    })
}

/// 0x00 + 4-byte big-endian id.
pub fn confluent_prefix(id: i64) -> Option<Vec<u8>> {
    let id = u32::try_from(id).ok()?;
    let mut out = vec![0u8];
    out.extend_from_slice(&id.to_be_bytes());
    Some(out)
}

/// Confluent Protobuf message indexes after the id: a zig-zag varint count, then that many zig-zag indexes;
/// a count of 0 means [0] (the first message of the file).
pub fn read_message_indexes(r: &mut Reader<'_>) -> DResult<Vec<i64>> {
    let n = r.zigzag()?;
    if n == 0 {
        return Ok(vec![0]);
    }
    if !(1..=64).contains(&n) {
        return r.fail(format!("invalid Protobuf message-index count {}", n));
    }
    let mut out = Vec::with_capacity(n as usize);
    for _ in 0..n {
        let i = r.zigzag()?;
        if i < 0 {
            return r.fail(format!("invalid Protobuf message index {}", i));
        }
        out.push(i);
    }
    Ok(out)
}

pub fn write_message_indexes(out: &mut Vec<u8>, indexes: &[i64]) {
    if indexes == [0] {
        out.push(0);
        return;
    }
    write_zigzag(out, indexes.len() as i64);
    for i in indexes {
        write_zigzag(out, *i);
    }
}

#[cfg(test)]
#[path = "sr_wire_tests.rs"]
mod tests;
