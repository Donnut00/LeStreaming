// signAndEditExecutable is disabled (electron-builder's winCodeSign archive needs
// symlink privileges on Windows), so embed icon/version info with rcedit here.
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')

function findRcedit() {
  const root = path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'winCodeSign')
  if (!fs.existsSync(root)) return null
  for (const d of fs.readdirSync(root)) {
    const p = path.join(root, d, 'rcedit-x64.exe')
    if (fs.existsSync(p)) return p
  }
  return null
}

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'win32') return
  const rcedit = findRcedit()
  if (!rcedit) {
    console.warn('afterPack: rcedit not found, exe icon not embedded')
    return
  }
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`)
  const icon = path.join(ctx.packager.projectDir, 'build', 'icon.ico')
  execFileSync(rcedit, [
    exe, '--set-icon', icon,
    '--set-version-string', 'ProductName', 'LeStreaming',
    '--set-version-string', 'FileDescription', 'LeStreaming',
    '--set-version-string', 'LegalCopyright', 'LeStreaming'
  ])
  console.log('afterPack: icon embedded in', exe)
}
