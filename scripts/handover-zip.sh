#!/bin/sh
# Makes a zip of the project to hand to someone:
# the source, docs, migrations and Git history, without node_modules, build
# output, .env (your keys) or other local files. Run it with: npm run handover
#
#   npm run handover                  → handover/Clippy-source-<version>-<date>.zip
#   npm run handover -- --no-history  → the same, without the .git folder
set -e
cd "$(dirname "$0")/.."

history=yes
for arg in "$@"; do
  case "$arg" in
    --no-history) history=no ;;
    *) echo "Unknown option: $arg (the only option is --no-history)" >&2; exit 1 ;;
  esac
done

version=$(node -p "require('./package.json').version")
name="Clippy-source-$version-$(date +%Y-%m-%d)"
mkdir -p handover
out="handover/$name.zip"
rm -f "$out"

# Everything in the project folder except these.
set -- \
  'node_modules/*' '*/node_modules/*' \
  'out/*' 'dist/*' 'handover/*' 'native/bin/*' \
  '.env' '.env.*' \
  '*.tsbuildinfo' '*.log' '.DS_Store' '*/.DS_Store'
excludes=""
for p in "$@"; do excludes="$excludes -x $p"; done
# .env.example is wanted, so it's added back below.
if [ "$history" = no ]; then excludes="$excludes -x .git/*"; fi

# The patterns are for zip, not the shell: no globbing while they're expanded.
set -f
# shellcheck disable=SC2086
zip -qry "$out" . $excludes
set +f
zip -q "$out" .env.example

# Check what went in: nothing that should stay here.
bad=$(zipinfo -1 "$out" | grep -E '(^|/)node_modules/|^out/|^dist/|^handover/|(^|/)\.env$|(^|/)\.env\.(local|production|development)$' || true)
if [ -n "$bad" ]; then
  echo "Stopped: the zip would include files that must stay on this Mac:" >&2
  echo "$bad" >&2
  rm -f "$out"
  exit 1
fi
# A real-looking key in any file (tests use obviously fake ones, like sk-ant-test-…).
if zipinfo -1 "$out" | grep -v '/$' | grep -v '^\.git/' | while read -r f; do unzip -p "$out" "$f" 2>/dev/null | grep -aEl 'sk-ant-api[0-9]{2}-[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9_-]{20,}' >/dev/null && echo "$f"; done | grep . ; then
  echo "Stopped: the files above look like they contain a real key. Remove it, then try again." >&2
  rm -f "$out"
  exit 1
fi

count=$(zipinfo -1 "$out" | grep -vc '/$')
size=$(du -h "$out" | cut -f1)
echo "Made $out ($count files, $size)."
echo "Send it with docs/SETUP-FROM-SCRATCH.md. It doesn't include .env: send the values they need separately, or have them make their own (see the guide)."
