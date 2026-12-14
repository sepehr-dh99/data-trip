//! Statement splitter of Run SQL file (and the Show DDL round trip tests): a streaming, line-at-a-time
//! scanner that knows quotes, comments, PostgreSQL dollar quotes / `E'…'` strings, MySQL `DELIMITER` and
//! `#` / `-- ` comments, and SQL Server `GO` lines. `sqlfile` feeds it and maps drivers to [`SplitConfig`].
//! 0.7.0: compound statements stay whole — a `;` inside an open `BEGIN … END` block never ends a statement
//! (MySQL / MariaDB routines, triggers, events; SQLite triggers; PostgreSQL `BEGIN ATOMIC`; T-SQL blocks), and a
//! SQL Server module (CREATE / ALTER PROCEDURE, FUNCTION, TRIGGER) runs to the next `GO` line or the end. The
//! rules are the console's (`src/sqlsplit.ts`); both run the shared corpus `scripts/fixtures/split-corpus.txt`.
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
    /// Which `BEGIN … END` blocks keep their `;` inside the statement (0.7.0).
    pub blocks: Blocks,
}

/// Dialect rules of compound statements: when BEGIN opens a block and END closes one.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Blocks {
    /// No block tracking: every `;` ends a statement.
    Off,
    /// `BEGIN ATOMIC` (SQL-standard function bodies); END is reserved.
    Postgres,
    /// In a routine / trigger / event, an open block, after `label:`, or `BEGIN NOT ATOMIC`; END is not reserved.
    Mysql,
    /// In a trigger or an open block (else BEGIN starts a transaction); END is not reserved.
    Sqlite,
    /// Any BEGIN but `BEGIN TRAN` / `TRANSACTION` / …; END is reserved. A module (CREATE / ALTER PROC,
    /// PROCEDURE, FUNCTION, TRIGGER) is never ended by `;`: its body runs to the end of the batch (GO / the end).
    Mssql,
}

/// BEGIN followed by these is a transaction, not a block.
const TXN_WORDS: &[&str] = &[
    "TRANSACTION",
    "TRAN",
    "WORK",
    "DEFERRED",
    "IMMEDIATE",
    "EXCLUSIVE",
    "ISOLATION",
    "READ",
    "DISTRIBUTED",
    "DIALOG",
    "CONVERSATION",
];
/// END followed by these closes nothing counted (END IF, END LOOP, …).
const END_NOT_CLOSER: &[&str] = &["IF", "LOOP", "WHILE", "REPEAT", "FOR", "CONVERSATION"];
/// CREATE / ALTER of these: a routine, whose body may hold blocks.
const ROUTINE_KINDS: &[&str] = &[
    "TRIGGER",
    "FUNCTION",
    "PROCEDURE",
    "PROC",
    "EVENT",
    "RULE",
    "PACKAGE",
];
/// CREATE / ALTER of these is settled as not a routine (later words don't change it).
const OBJECT_KINDS: &[&str] = &[
    "TABLE",
    "VIEW",
    "INDEX",
    "SEQUENCE",
    "SCHEMA",
    "DATABASE",
    "TYPE",
    "USER",
    "ROLE",
    "DOMAIN",
    "EXTENSION",
    "SERVER",
    "LOGIN",
    "COLLATION",
    "CONVERSION",
    "AGGREGATE",
    "OPERATOR",
    "POLICY",
    "PUBLICATION",
    "SUBSCRIPTION",
    "STATISTICS",
    "TABLESPACE",
    "TEXT",
    "LANGUAGE",
    "OWNED",
    "SYNONYM",
    "ASSEMBLY",
    "CERTIFICATE",
    "CREDENTIAL",
    "ACCESS",
    "CAST",
    "TRANSFORM",
];

/// The token after a pending BEGIN / END.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Next<'a> {
    /// The statement's terminator (`;`, the client delimiter) or the end of the script.
    Term,
    /// A keyword or bare name (upper case).
    Word(&'a str),
    /// A quoted name (`"…"`, `` `…` ``, `[…]`).
    Name,
    /// Anything else (a string, a number, punctuation).
    Other,
}

/// The token before the current one, as far as the block rules care.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Last {
    None,
    Dot,
    Colon,
    End,
    AsFor,
    Other,
}

/// Token-level state of the current statement (blocks, routine head).
struct Tracker {
    rules: Blocks,
    tokens: u32,
    /// The statement starts with CREATE / ALTER and its object kind isn't settled yet.
    head: bool,
    routine: bool,
    /// SQL Server module: `;` doesn't end it.
    module: bool,
    paren: u32,
    last: Last,
    /// Open blocks (true) and CASEs (false), innermost last.
    stack: Vec<bool>,
    blocks: u32,
    begin_pend: bool,
    begin_colon: bool,
    end_pend: bool,
    label_pend: bool,
}

impl Tracker {
    fn new(rules: Blocks) -> Self {
        Tracker {
            rules,
            tokens: 0,
            head: false,
            routine: false,
            module: false,
            paren: 0,
            last: Last::None,
            stack: Vec::new(),
            blocks: 0,
            begin_pend: false,
            begin_colon: false,
            end_pend: false,
            label_pend: false,
        }
    }

    fn reset(&mut self) {
        *self = Tracker::new(self.rules);
    }

    fn pop(&mut self) {
        if self.stack.pop() == Some(true) {
            self.blocks -= 1;
        }
    }

    /// Decides a pending BEGIN / END / `END label` with the token after it.
    fn resolve(&mut self, t: Next) {
        let w = match t {
            Next::Word(w) => w,
            _ => "",
        };
        let top = self.stack.last().copied();
        if self.label_pend {
            self.label_pend = false;
            if t == Next::Term && top == Some(true) {
                self.pop();
            }
        }
        if self.begin_pend {
            self.begin_pend = false;
            let txn = t == Next::Term || TXN_WORDS.contains(&w);
            let block = match self.rules {
                Blocks::Postgres => w == "ATOMIC",
                Blocks::Mysql => {
                    !txn && (self.routine || self.blocks > 0 || self.begin_colon || w == "NOT")
                }
                Blocks::Sqlite => !txn && (self.routine || self.blocks > 0),
                Blocks::Mssql => !txn,
                Blocks::Off => false,
            };
            if block {
                self.stack.push(true);
                self.blocks += 1;
            }
        }
        if self.end_pend {
            self.end_pend = false;
            if w == "CASE" {
                if top == Some(false) {
                    self.pop();
                }
            } else if END_NOT_CLOSER.contains(&w) {
                // END IF / END LOOP …: nothing counted
            } else if top == Some(false) {
                self.pop();
            } else if top == Some(true) {
                match self.rules {
                    // END is not reserved: it closes a block only right before the terminator (MySQL: or
                    // `END label` + terminator)
                    Blocks::Sqlite => {
                        if t == Next::Term {
                            self.pop();
                        }
                    }
                    Blocks::Mysql => match t {
                        Next::Term => self.pop(),
                        Next::Name => self.label_pend = true,
                        Next::Word(x) if !matches!(x, "BEGIN" | "END" | "CASE") => {
                            self.label_pend = true
                        }
                        _ => {}
                    },
                    _ => self.pop(),
                }
            }
        }
    }

    /// A word token (`up`: upper case; digit- or `$`-led words are numbers).
    fn word(&mut self, up: &str) {
        let num = up.starts_with(|c: char| c.is_ascii_digit() || c == '$');
        if num {
            self.other(false);
            return;
        }
        self.resolve(Next::Word(up));
        let first = self.tokens == 0;
        let dotted = self.last == Last::Dot;
        self.tokens += 1;
        if dotted {
            // schema.end: a name, not a keyword
            self.last = Last::Other;
            return;
        }
        let after_end = self.last == Last::End;
        let after_as = self.last == Last::AsFor;
        match up {
            "BEGIN" => {
                self.begin_pend = true;
                self.begin_colon = self.last == Last::Colon;
            }
            "END" => self.end_pend = true,
            "CASE" if !after_end => self.stack.push(false),
            _ => {}
        }
        if self.paren == 0 {
            if first {
                self.head = up == "CREATE" || up == "ALTER";
            } else if self.head {
                if up == "WITH" && after_as {
                    self.head = false;
                } else if ROUTINE_KINDS.contains(&up) {
                    self.routine = true;
                    self.module = self.rules == Blocks::Mssql
                        && matches!(up, "PROC" | "PROCEDURE" | "FUNCTION" | "TRIGGER");
                    self.head = false;
                } else if OBJECT_KINDS.contains(&up) {
                    self.head = false;
                }
            }
        }
        self.last = match up {
            "END" => Last::End,
            "AS" | "FOR" => Last::AsFor,
            _ => Last::Other,
        };
    }

    /// A quoted name (`name`) or a string / number.
    fn other(&mut self, name: bool) {
        self.resolve(if name { Next::Name } else { Next::Other });
        self.tokens += 1;
        self.last = Last::Other;
    }

    fn punct(&mut self, c: char) {
        self.resolve(Next::Other);
        self.tokens += 1;
        match c {
            '(' => self.paren += 1,
            ')' => self.paren = self.paren.saturating_sub(1),
            _ => {}
        }
        self.last = match c {
            '.' => Last::Dot,
            ':' => Last::Colon,
            _ => Last::Other,
        };
    }

    /// At a `;`: true when it ends the statement (no open block, not a SQL Server module).
    fn semicolon_ends(&mut self) -> bool {
        self.resolve(Next::Term);
        self.blocks == 0 && !self.module
    }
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
    /// The word being read (upper case) and whether it is a number (digits / `$`-led, dots allowed).
    word: String,
    word_num: bool,
    track: Tracker,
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
            word: String::new(),
            word_num: false,
            track: Tracker::new(cfg.blocks),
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
        self.word.clear();
        self.track.reset();
    }

    /// Ends the word being read (at any character that can't continue it).
    fn flush_word(&mut self) {
        if !self.word.is_empty() {
            let w = std::mem::take(&mut self.word);
            self.track.word(&w);
            self.word = w;
            self.word.clear();
        }
    }

    fn delimiter_at(&self, chars: &[char], i: usize) -> bool {
        !self.cfg.go_only && chars[i..].starts_with(&self.delimiter)
    }

    /// Feeds one line (with its line break, if any). Finished statements are appended to `out`.
    pub fn feed_line(&mut self, line: &str, line_no: u64) {
        if self.mode == Mode::Normal {
            if self.cfg.mysql && !self.content {
                if let Some(rest) = strip_prefix_ci(line.trim(), "delimiter") {
                    if let (true, Some(arg)) = (
                        rest.starts_with([' ', '\t']),
                        rest.split_whitespace().next(),
                    ) {
                        // the first token after DELIMITER (the rest of the line is ignored)
                        self.delimiter = arg.chars().collect();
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
                        self.flush_word();
                        // `;` inside an open BEGIN … END block is part of the statement; a client delimiter
                        // (MySQL `DELIMITER x`) always ends it
                        if self.delimiter != [';'] || self.track.semicolon_ends() {
                            i += self.delimiter.len();
                            self.push();
                            continue;
                        }
                    }
                    if is_ident(c) && !c.is_whitespace() {
                        if self.word.is_empty() {
                            self.mark_content(line_no);
                            let tag = if c == '$' && self.cfg.dollar && !is_ident(self.prev) {
                                dollar_tag(&chars[i..])
                            } else {
                                None
                            };
                            if let Some(len) = tag {
                                // a PostgreSQL `$tag$` body (one token)
                                self.track.other(false);
                                self.tag = chars[i..i + len].to_vec();
                                self.buf.extend(&chars[i..i + len]);
                                self.mode = Mode::Dollar;
                                i += len;
                                continue;
                            }
                            self.word_num = c.is_ascii_digit() || c == '$';
                        }
                        self.word.extend(c.to_uppercase());
                        self.buf.push(c);
                        self.shift(c);
                        i += 1;
                        continue;
                    }
                    if c == '.' && self.word_num && !self.word.is_empty() {
                        self.buf.push(c);
                        self.shift(c);
                        i += 1;
                        continue;
                    }
                    self.flush_word();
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
                        self.track.other(c != '\'');
                        self.buf.push(c);
                        self.mode = Mode::Quote(c, esc);
                        i += 1;
                        continue;
                    }
                    if c == '[' && self.cfg.brackets {
                        self.track.other(true);
                        self.buf.push(c);
                        self.mode = Mode::Bracket;
                        i += 1;
                        continue;
                    }
                    self.track.punct(c);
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
