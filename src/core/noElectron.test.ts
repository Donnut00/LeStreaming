import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

function collectTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectTsFiles(full))
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

test('src/core never imports electron', () => {
  const coreDir = join(__dirname)
  const files = collectTsFiles(coreDir)
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    const content = readFileSync(file, 'utf8')
    expect(content, file).not.toMatch(/\bfrom\s+['"]electron['"]|\bimport\s*\(\s*['"]electron['"]\s*\)|\brequire\s*\(\s*['"]electron['"]\s*\)/)
  }
})
