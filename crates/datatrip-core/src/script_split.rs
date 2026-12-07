//! Statement splitter of Run SQL file (and the Show DDL round trip tests): a streaming, line-at-a-time
//! scanner that knows quotes, comments, PostgreSQL dollar quotes / `E'…'` strings, MySQL `DELIMITER` and
//! `#` / `-- ` comments, and SQL Server `GO` lines. `sqlfile` feeds it and maps drivers to [`SplitConfig`].
//! Std only: `rustc --edition 2021 --test src/script_split.rs`.

/// Dialect rules of the splitter (the same as `src/sqlsplit.ts` + client-side separators).
#[derive(Clone, Copy)]
pub struct SplitConfig {
    /// `[..]` quotes an identifier (SQL Server, SQLite).
    pub brackets: bool,
    /// PostgreSQL `$tag$ … $tag$` bodies and `E'…'` strings.
    pub dollar: bool,
    /// Backslash escapes inside '…' and "…" (MySQL).
    pub backslash: bool,
    /// MySQL: `#` line comments, `/*! … */` executable comments, the client's `DELIMITER` command.
    pub mysql: bool,
    /// SQL Server: a line with just `GO` ends a batch.
    pub go: bool,
    /// SQL Server script with GO lines: only GO separates (`;` stays inside the batch).
    pub go_only: bool,
    /// Block comments nest (PostgreSQL, SQL Server); in MySQL and SQLite the first `*/` ends a comment.
    pub nested: bool,
    /// `]]` inside `[…]` is an escaped `]` (SQL Server); SQLite's `[names]` end at the first `]`.
    pub bracket_escapes: bool,
}

/// One statement of a script: its text (trimmed, without the separator) and the line it starts on.
#[derive(Debug)]
pub struct Stmt {
    pub line: u64,
    pub sql: String,
    /// Bytes of the file read when the statement ended (progress).
    pub end_byte: u64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Normal,
    /// A quoted string / identifier: the quote char and whether backslash escapes.
    Quote(char, bool),
    Bracket,
    /// Block comment nesting depth.
    Block(u32),
    Dollar,
}

fn is_ident(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '$' || !c.is_ascii()
}

/// Length of a `$tag$` / `$$` opener at the start of `s` (which starts with `$`), if any.
fn dollar_tag(s: &[char]) -> Option<usize> {
    let mut j = 1;
    while j < s.len() && j < 80 {
        let c = s[j];
        if c == '$' {
            return Some(j + 1);
        }
        let ok = if j == 1 {
            c.is_alphabetic() || c == '_' || !c.is_ascii()
        } else {
            c.is_alphanumeric() || c == '_' || !c.is_ascii()
        };
        if !ok {
            return None;
        }
        j += 1;
    }
    None
}

/// `s` without `prefix`, matched ASCII case-insensitively.
fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let n = prefix.len();
    if s.len() >= n && s.is_char_boundary(n) && s[..n].eq_ignore_ascii_case(prefix) {
        Some(&s[n..])
    } else {
        None
    }
}

/// `GO` or `GO 5` on its own line (SQL Server batch separator).
fn is_go_line(line: &str) -> bool {
    let t = line.trim();
    match strip_prefix_ci(t, "go") {
        Some("") => true,
        Some(rest) => {
            rest.starts_with(char::is_whitespace) && rest.trim().chars().all(|c| c.is_ascii_digit())
        }
        None => false,
    }
}

pub struct Splitter {
    cfg: SplitConfig,
    mode: Mode,
    tag: Vec<char>,
    delimiter: Vec<char>,
    buf: String,
    content: bool,
    /// The current block comment belongs to the statement (it started after content, or is `/*! … */`).
    keep_comment: bool,
    start_line: u64,
    prev: char,
    prev2: char,
    /// A `GO` line was seen (SQL Server).
    pub saw_go: bool,
    pub out: Vec<Stmt>,
}

impl Splitter {
    pub fn new(cfg: SplitConfig) -> Self {
        Splitter {
            cfg,
            mode: Mode::Normal,
            tag: Vec::new(),
            delimiter: vec![';'],
            buf: String::new(),
            content: false,
            keep_comment: false,
            start_line: 0,
            prev: ' ',
            prev2: ' ',
            saw_go: false,
            out: Vec::new(),
        }
    }

    fn mark_content(&mut self, line_no: u64) {
        if !self.content {
            self.content = true;
            self.start_line = line_no;
        }
    }

    fn shift(&mut self, c: char) {
        self.prev2 = self.prev;
        self.prev = c;
    }

    fn push(&mut self) {
        // Content always puts a non-space character in `buf`; the trim check only guards against ever emitting an
        // empty statement.
        if self.content && !self.buf.trim().is_empty() {
            let s = std::mem::take(&mut self.buf);
            let t = s.trim();
            let sql = if t.len() == s.len() { s } else { t.to_string() };
            self.out.push(Stmt {
                line: self.start_line,
                sql,
                end_byte: 0,
            });
        }
        self.buf.clear();
        self.content = false;
        self.prev = ' ';
        self.prev2 = ' ';
    }

    fn delimiter_at(&self, chars: &[char], i: usize) -> bool {
        !self.cfg.go_only && chars[i..].starts_with(&self.delimiter)
    }

    /// Feeds one line (with its line break, if any). Finished statements are appended to `out`.
    pub fn feed_line(&mut self, line: &str, line_no: u64) {
        if self.mode == Mode::Normal {
            if self.cfg.mysql && !self.content {
                if let Some(rest) = strip_prefix_ci(line.trim(), "delimiter") {
                    if rest.starts_with(char::is_whitespace) && !rest.trim().is_empty() {
                        self.delimiter = rest.trim().chars().collect();
                        self.buf.clear();
                        return;
                    }
                }
            }
            if self.cfg.go && is_go_line(line) {
                self.saw_go = true;
                self.push();
                return;
            }
        }
        let chars: Vec<char> = line.chars().collect();
        let n = chars.len();
        let mut i = 0;
        while i < n {
            let c = chars[i];
            let next = if i + 1 < n { chars[i + 1] } else { '\0' };
            match self.mode {
                Mode::Normal => {
                    if self.delimiter_at(&chars, i) {
                        i += self.delimiter.len();
                        self.push();
                        continue;
                    }
                    if c.is_whitespace() {
                        if self.content {
                            self.buf.push(c);
                        }
                        self.shift(c);
                        i += 1;
                        continue;
                    }
                    // MySQL: `--` starts a comment only before whitespace / a control character.
                    let dash = c == '-'
                        && next == '-'
                        && (!self.cfg.mysql
                            || chars
                                .get(i + 2)
                                .is_none_or(|x| x.is_whitespace() || x.is_control()));
                    if dash || (c == '#' && self.cfg.mysql) {
                        // Line comment: the rest of the line (dropped before the statement starts).
                        if self.content {
                            self.buf.extend(&chars[i..]);
                        }
                        self.shift(' ');
                        break;
                    }
                    if c == '/' && next == '*' {
                        if self.cfg.mysql && i + 2 < n && chars[i + 2] == '!' {
                            self.mark_content(line_no);
                        }
                        self.keep_comment = self.content;
                        if self.keep_comment {
                            self.buf.push_str("/*");
                        }
                        self.mode = Mode::Block(1);
                        i += 2;
                        continue;
                    }
                    self.mark_content(line_no);
                    if c == '\'' || c == '"' || c == '`' {
                        let e_string = self.cfg.dollar
                            && c == '\''
                            && (self.prev == 'E' || self.prev == 'e')
                            && !is_ident(self.prev2);
                        let esc = (self.cfg.backslash && c != '`') || e_string;
                        self.buf.push(c);
                        self.mode = Mode::Quote(c, esc);
                        i += 1;
                        continue;
                    }
                    if c == '[' && self.cfg.brackets {
                        self.buf.push(c);
                        self.mode = Mode::Bracket;
                        i += 1;
                        continue;
                    }
                    if c == '$' && self.cfg.dollar && !is_ident(self.prev) {
                        if let Some(len) = dollar_tag(&chars[i..]) {
                            self.tag = chars[i..i + len].to_vec();
                            self.buf.extend(&chars[i..i + len]);
                            self.mode = Mode::Dollar;
                            i += len;
                            continue;
                        }
                    }
                    self.buf.push(c);
                    self.shift(c);
                    i += 1;
                }
                Mode::Quote(q, esc) => {
                    self.buf.push(c);
                    if esc && c == '\\' {
                        if i + 1 < n {
                            self.buf.push(chars[i + 1]);
                        }
                        i += 2;
                        continue;
                    }
                    if c == q {
                        if next == q {
                            self.buf.push(next);
                            i += 2;
                            continue;
                        }
                        self.mode = Mode::Normal;
                        self.prev2 = ' ';
                        self.prev = q;
                    }
                    i += 1;
                }
                Mode::Bracket => {
                    self.buf.push(c);
                    if c == ']' {
                        if self.cfg.bracket_escapes && next == ']' {
                            self.buf.push(next);
                            i += 2;
                            continue;
                        }
                        self.mode = Mode::Normal;
                        self.prev2 = ' ';
                        self.prev = ']';
                    }
                    i += 1;
                }
                Mode::Block(depth) => {
                    if self.cfg.nested && c == '/' && next == '*' {
                        if self.keep_comment {
                            self.buf.push_str("/*");
                        }
                        self.mode = Mode::Block(depth + 1);
                        i += 2;
                        continue;
                    }
                    if c == '*' && next == '/' {
                        if self.keep_comment {
                            self.buf.push_str("*/");
                        }
                        self.mode = if depth <= 1 {
                            Mode::Normal
                        } else {
                            Mode::Block(depth - 1)
                        };
                        self.shift(' ');
                        i += 2;
                        continue;
                    }
                    if self.keep_comment {
                        self.buf.push(c);
                    }
                    i += 1;
                }
                Mode::Dollar => {
                    if c == '$' && chars[i..].starts_with(&self.tag) {
                        self.buf.extend(&chars[i..i + self.tag.len()]);
                        i += self.tag.len();
                        self.mode = Mode::Normal;
                        self.prev2 = ' ';
                        self.prev = '$';
                        continue;
                    }
                    self.buf.push(c);
                    i += 1;
                }
            }
        }
    }

    /// End of input: the last statement (even an unterminated one) is emitted.
    pub fn finish(&mut self) {
        self.mode = Mode::Normal;
        self.push();
    }
}

#[cfg(test)]
#[path = "script_split_tests.rs"]
mod tests;
