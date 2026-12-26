// electron-builder's afterSign hook (see electron-builder.yml).
//
// The build is first signed ad hoc. If this Mac has the "Clippy Local Signing"
// certificate (made once by `npm run signing-cert`), the app is signed again
// with it, before the .dmg is made. A fixed signature lets the privacy
// settings recognise every new build as the same app, so the microphone,
// Screen Recording and Accessibility permissions carry over. (The Keychain
// still asks once per build: it needs an Apple Team ID for that.) Without the
// certificate, the build stays ad hoc, as before.
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const IDENTITY = 'Clippy Local Signing'

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  let identities = ''
  try {
    identities = run('security', ['find-identity', '-p', 'codesigning'])
  } catch {
    identities = ''
  }
  if (!identities.includes(`"${IDENTITY}"`)) {
    console.log(`  • no "${IDENTITY}" certificate on this Mac: the app stays ad hoc signed (to keep privacy permissions across builds, run: npm run signing-cert)`)
    return
  }
  try {
    // --deep signs the nested frameworks and helper apps too; entitlements and flags are kept.
    run('codesign', ['--force', '--deep', '--preserve-metadata=entitlements,flags', '--sign', IDENTITY, app])
    run('codesign', ['--verify', '--deep', '--strict', app])
    console.log(`  • signed with "${IDENTITY}"`)
  } catch (err) {
    // Never leave a half-signed app: put the ad hoc signature back, and say so.
    run('codesign', ['--force', '--deep', '--sign', '-', app])
    console.log(`  • couldn't sign with "${IDENTITY}", so the app stays ad hoc signed: ${String(err.stderr || err.message).trim()}`)
  }
}
