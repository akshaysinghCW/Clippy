#!/bin/sh
# Makes "Clippy Local Signing": a code-signing certificate that exists only in
# this Mac's login keychain. Builds signed with it look like the same app to
# the privacy settings, so the microphone, Screen Recording and Accessibility
# permissions carry over from one build to the next.
# It does NOT stop the Keychain prompt for "Clippy Safe Storage": the Keychain
# recognises an app across builds only by an Apple Team ID (Apple Developer
# Program), so it asks once for each new build.
# Run once: npm run signing-cert
# It's not an Apple certificate: other people's Macs treat the app as before
# (unidentified developer, see INSTALL.md). It never leaves this Mac and is
# never committed.
set -eu
NAME="Clippy Local Signing"
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"

if [ "$(uname)" != "Darwin" ]; then
  echo "This makes a certificate in the macOS Keychain: run it on the Mac."
  exit 1
fi
if security find-identity -p codesigning | grep -q "\"$NAME\""; then
  echo "\"$NAME\" is already in your keychain. Nothing to do."
  exit 0
fi

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cat > "$dir/cert.cnf" <<CNF
[req]
distinguished_name = dn
prompt = no
x509_extensions = ext
[dn]
CN = $NAME
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
CNF

# macOS's own openssl (LibreSSL), whose .p12 files the Keychain can read.
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$dir/cert.cnf" \
  -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
pass=$(/usr/bin/openssl rand -hex 16)
# A newer openssl (3.x) needs -legacy for a .p12 the Keychain can import; LibreSSL has no such option.
legacy=""
if /usr/bin/openssl pkcs12 -help 2>&1 | grep -q -- "-legacy"; then legacy="-legacy"; fi
/usr/bin/openssl pkcs12 -export $legacy -name "$NAME" -inkey "$dir/key.pem" -in "$dir/cert.pem" \
  -out "$dir/cert.p12" -passout "pass:$pass"
# -T: codesign may use the key without asking each time.
security import "$dir/cert.p12" -k "$KEYCHAIN" -P "$pass" -T /usr/bin/codesign >/dev/null

if security find-identity -p codesigning | grep -q "\"$NAME\""; then
  echo "Made \"$NAME\" (valid for 10 years). From now on, npm run dist signs with it."
  echo "The Keychain still asks once for each new build (choose Always Allow); the privacy permissions now carry over."
else
  echo "Something went wrong: \"$NAME\" isn't in the keychain. Nothing was changed in Clippy."
  exit 1
fi
