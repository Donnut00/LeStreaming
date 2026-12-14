import { spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const sevenBin = require('7zip-bin')

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(__dirname, '..')
const targetDir = join(projectRoot, 'resources', 'mpv')
const targetExe = join(targetDir, 'mpv.exe')

const RELEASE_API = 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest'
const PRIMARY_RE = /^mpv-x86_64-v3-.*\.7z$/
const FALLBACK_RE = /^mpv-x86_64-\d.*\.7z$/

async function fetchWithRetry(url, init, attempts = 3) {
  let lastErr
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, init)
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`)
      return res
    } catch (err) {
      lastErr = err
      if (i < attempts) {
        await new Promise((r) => setTimeout(r, 1500 * i))
      }
    }
  }
  throw lastErr
}

async function main() {
  if (existsSync(targetExe)) {
    console.log(`[fetch-mpv] Already present: ${targetExe}`)
    return
  }

  console.log(`[fetch-mpv] Querying ${RELEASE_API}...`)
  // Token only for api.github.com (rate limit); never sent to the asset download (redirects to S3/Azure)
  const token = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim()
  const relRes = await fetchWithRetry(RELEASE_API, {
    headers: {
      'User-Agent': 'LeStreaming-fetch-mpv',
      Accept: 'application/vnd.github+json',
      ...(token && { Authorization: `Bearer ${token}` })
    }
  })
  const release = await relRes.json()
  const assets = Array.isArray(release.assets) ? release.assets : []

  const asset =
    assets.find((a) => PRIMARY_RE.test(a.name)) ||
    assets.find((a) => FALLBACK_RE.test(a.name))

  if (!asset) {
    throw new Error(
      `No matching mpv asset found in release ${release.tag_name}. Available: ${assets.map((a) => a.name).join(', ')}`
    )
  }

  mkdirSync(targetDir, { recursive: true })
  const archivePath = join(targetDir, asset.name)

  console.log(`[fetch-mpv] Downloading ${asset.name} (${(asset.size / 1024 / 1024).toFixed(1)} MiB)...`)
  const dlRes = await fetchWithRetry(asset.browser_download_url, {
    headers: { 'User-Agent': 'LeStreaming-fetch-mpv' },
    redirect: 'follow'
  })
  if (!dlRes.body) throw new Error('Empty download body')
  await pipeline(Readable.fromWeb(dlRes.body), createWriteStream(archivePath))

  console.log(`[fetch-mpv] Extracting to ${targetDir}...`)
  const res = spawnSync(sevenBin.path7za, ['x', archivePath, `-o${targetDir}`, '-y'], {
    stdio: 'inherit'
  })
  rmSync(archivePath, { force: true })

  if (res.status !== 0) {
    throw new Error(`7zip extraction failed with exit code ${res.status}`)
  }

  // Flatten if extracted into a single nested folder
  if (!existsSync(targetExe)) {
    const entries = readdirSync(targetDir, { withFileTypes: true })
    const subDir = entries.find((e) => e.isDirectory() && existsSync(join(targetDir, e.name, 'mpv.exe')))
    if (subDir) {
      const nested = join(targetDir, subDir.name)
      for (const item of readdirSync(nested)) {
        renameSync(join(nested, item), join(targetDir, item))
      }
      rmSync(nested, { recursive: true, force: true })
    }
  }

  if (!existsSync(targetExe)) {
    throw new Error(`Extraction completed but ${targetExe} was not found`)
  }

  console.log(`[fetch-mpv] Ready: ${targetExe}`)
}

main().catch((err) => {
  console.error('[fetch-mpv] Error:', err)
  process.exit(1)
})
