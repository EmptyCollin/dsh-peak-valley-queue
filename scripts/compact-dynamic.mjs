// scripts/compact-dynamic.mjs — generate comment/blank-stripped dynamic bodies
// for cordis_define transmission (semantics identical, much smaller).
// Run: node scripts/compact-dynamic.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const name of ['dynamic-host-body', 'dynamic-client-body']) {
  const src = readFileSync(join(root, 'lib', name + '.txt'), 'utf8')
  const lines = src.split('\n')
  const out = []
  for (const line of lines) {
    const t = line.trim()
    if (!t) continue
    if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue
    out.push(line)
  }
  const compact = out.join('\n')
  writeFileSync(join(root, 'lib', name + '.compact.txt'), compact)
  console.log(name + ': ' + src.length + ' -> ' + compact.length + ' bytes')
}
