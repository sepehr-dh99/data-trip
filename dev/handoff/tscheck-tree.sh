#!/bin/sh
# Adapted from /home/claude/tscheck.sh: loose type-check of a copied tree; third-party modules stubbed as `any`.
# Usage: tscheck-tree.sh <tree>   (works on a scratch copy at <tree>-tc)
SRC="${1:-/home/claude/datatrip}"; [ "$SRC" = /tmp/dtsrc-wrap ] && SRC=/home/claude/datatrip; TC=/tmp/tc
rm -rf "$TC" && mkdir -p "$TC" && cp -r "$SRC/src" "$SRC/tsconfig.json" "$TC/"
cd "$TC" || exit 1
{ grep -rhoE 'from "[^".][^"]*"' src; grep -rhoE 'import\("[^".][^"]*"\)' src | sed -E 's/import\((.*)\)/from \1/'; } \
  | sort -u | grep -v '"vite/client"' | sed -E 's/from "(.*)"/declare module "\1";/' > src/stubs.d.ts
# minimal vite/client shim (CSS side-effect imports, import.meta.glob/env)
mkdir -p node_modules/vite
cat > node_modules/vite/client.d.ts <<'D'
declare module "*.css";
interface ImportMetaEnv { readonly [key: string]: string | boolean | undefined }
interface ImportMeta {
  readonly env: ImportMetaEnv;
  glob<M = unknown>(pattern: string | string[], options?: { eager?: false }): Record<string, () => Promise<M>>;
}
D
echo '{"name":"vite","version":"0.0.0","types":"client.d.ts"}' > node_modules/vite/package.json
tsc --noEmit -p . 2>&1 | grep -v "TS2709\|TS2347\|TS7006\|TS7031"
echo "tscheck done"
