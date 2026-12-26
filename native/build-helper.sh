#!/bin/sh
# Builds the computer-use helper (Stage 25) into native/bin/cu-helper.
# Needs Apple's command line tools (swiftc) on the Mac that builds the app;
# people who install the app don't need them. Skips the build if it's up to date.
set -e
cd "$(dirname "$0")"
out=bin/cu-helper
src=cu-helper/main.swift
if [ -x "$out" ] && [ "$out" -nt "$src" ]; then exit 0; fi
if ! xcrun -f swiftc >/dev/null 2>&1; then
  echo "build-helper: swiftc isn't installed, so computer use won't be available (run: xcode-select --install)" >&2
  exit 0
fi
mkdir -p bin
xcrun swiftc -O -target arm64-apple-macos13 "$src" -o "$out"
echo "build-helper: built $out"
