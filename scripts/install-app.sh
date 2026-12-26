#!/bin/sh
# After a build (npm run dist runs this last): put the new app in
# /Applications, replacing the old one, and remove the loose copy the build
# leaves in dist/mac-arm64. That way this Mac has one copy, in Applications,
# and Launchpad shows only that one. Partners still install from the .dmg.
#
#   npm run install-app    # do it again without rebuilding
set -e
cd "$(dirname "$0")/.."
name=$(node -p "require('./package.json').productName")
apps="${CLIPPY_APPS_DIR:-/Applications}"   # another folder only for testing
built="dist/mac-arm64/$name.app"
target="$apps/$name.app"

if [ ! -d "$built" ]; then
  echo "There's no $built to install. Run: npm run dist"
  exit 1
fi
if [ ! -w "$apps" ]; then
  echo "Can't write to $apps. Install from the .dmg in dist instead (see INSTALL.md)."
  exit 1
fi

# The app can't be replaced while it's open: ask it to quit, and wait.
if pgrep -xq "$name"; then
  echo "Quitting $name so it can be updated…"
  osascript -e "quit app \"$name\"" >/dev/null 2>&1 || true
  i=0
  while pgrep -xq "$name" && [ "$i" -lt 30 ]; do
    sleep 0.5
    i=$((i + 1))
  done
  if pgrep -xq "$name"; then
    echo "$name is still open. Quit it (⌘Q), then run: npm run install-app"
    exit 1
  fi
fi

if ! { rm -rf "$target" && ditto "$built" "$target"; }; then
  echo ""
  echo "macOS didn't let Terminal replace $name in $apps."
  echo "Allow Terminal in System Settings > Privacy & Security > App Management, then run: npm run install-app"
  echo "(Or drag $built into Applications yourself.)"
  exit 1
fi
rm -rf "dist/mac-arm64"

version=$(node -p "require('./package.json').version")
echo ""
echo "Installed $name $version in $apps. Open it from Applications or Launchpad."
