// Where SQL keywords sit in the completion list once code insight is on (pure; node tests: scripts/test-insight.mjs).
//
// CodeMirror ranks completions in a section BELOW every completion that has no section (it subtracts 1e5 per section
// from the score). Code insight's columns / tables are sectioned (Columns, Tables, ...), the language's keywords are
// not, so typing `o` after WHERE listed every keyword containing an "o" first, and the 100 rendered rows never reached
// the column names. While insight owns schema completion the keywords therefore get a section of their own, after
// all of insight's (whose ranks are 0-4).

/** Rank of the keywords section: after every code insight section. */
export const KEYWORD_SECTION_RANK = 99;

/** The `keywordCompletion` builder of the SQL language: the keyword / type, in the last section. */
export function sectionedKeyword(label: string, type: string): { label: string; type: string; section: { name: string; rank: number } } {
  return { label, type, section: { name: "Keywords", rank: KEYWORD_SECTION_RANK } };
}
