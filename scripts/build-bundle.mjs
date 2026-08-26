// scripts/build-bundle.mjs — regenerate lib/client.bundle.js from
// lib/client-core.js + lib/client.js (the static web client half).
//
// The client-modules registry serves /plugins/dsh-peak-valley-queue/client.js
// to the browser, and the browser loader requires each bundle to self-register
// via `window.__ModuleLoader__.load({ id, factory })` (the same form
// dsh-todo-enhancer / dsh-context ship). The generated bundle is COMMITTED so
// installs never need a build step. Run: node scripts/build-bundle.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outPath = join(root, 'lib', 'client.bundle.js')

function deExport(source) {
  return source
    .split('\n')
    .filter((line) => {
      const t = line.trimStart()
      if (/^import\s+React\s+from/.test(t)) return false // React becomes require('react')
      if (/^import\s*\{/.test(t)) return false // drop internal imports (cores are concatenated)
      if (/^export\s*\{/.test(t)) return false // drop pure re-export lines
      if (/^export\s+default/.test(t)) return false
      return true
    })
    .map((line) => line.replace(/^export\s+/, '')) // strip the export keyword
    .join('\n')
}

const core = deExport(readFileSync(join(root, 'lib', 'client-core.js'), 'utf8'))
const entry = deExport(readFileSync(join(root, 'lib', 'client.js'), 'utf8'))

const body = (core + '\n' + entry + '\n').split('\n').map((l) => '    ' + l).join('\n')

// Guard: required top-level bindings must survive the transform.
const expected = ['name', 'inject', 'apply', 'createClientCore', 'callHost']
for (const id of expected) {
  if (!new RegExp(`\\b${id}\\s*=`).test(body) && !new RegExp(`function ${id}\\b`).test(body)) {
    console.error(`build-bundle: expected binding "${id}" missing after transform — shape changed?`)
    process.exit(1)
  }
}

const out = `/* dsh-peak-valley-queue — CLIENT bundle (web platform, module-loader form).
 *
 * Generated from lib/client-core.js + lib/client.js by scripts/build-bundle.mjs
 * — do not edit by hand. The client-modules registry serves
 * /plugins/dsh-peak-valley-queue/client.js and the browser loader requires each
 * bundle to self-register via window.__ModuleLoader__.load({ id, factory }).
 */
window.__ModuleLoader__.load({
  id: 'dsh-peak-valley-queue',
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require('react');
${body}
    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  }
});
`

writeFileSync(outPath, out)
console.log(`build-bundle: wrote ${outPath} (${out.split('\n').length} lines)`)
