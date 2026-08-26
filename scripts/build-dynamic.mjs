/**
 * Generate the self-contained dynamic-runner bodies from the shared cores.
 *
 * The dynamic runner evaluates a plain function body with sandbox builtins
 * (ctx, React, host, harness, console) and NO import/export. The cores are
 * written as plain JS with a single `export function` line that this script
 * strips, then wraps into `return { inject, apply(ctx) { ... } }`.
 *
 * Run:  node scripts/build-dynamic.mjs   (from the package root)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function coreSource(rel) {
  return readFileSync(join(root, rel), 'utf8').replace(/^export\s+/gm, '')
}

function wrapBody(core, adapter) {
  return 'return {\n  inject: [\'timer\'],\n  apply(ctx) {\n' + core + '\n' + adapter + '\n  },\n}\n'
}

const hostAdapter = [
  "    const io = {",
  "      handle(method, handler) {",
  "        if (typeof harness !== 'undefined' && harness && typeof harness.handle === 'function') harness.handle(method, handler)",
  "      },",
  "    }",
  "    createHostCore(ctx, io)",
].join('\n')

const clientAdapter = [
  "    const call = (method, args) => {",
  "      if (typeof host !== 'undefined' && host && typeof host.call === 'function') return host.call(method, args)",
  "      return Promise.reject(new Error('host.call unavailable'))",
  "    }",
  "    createClientCore(ctx, call)",
].join('\n')

writeFileSync(join(root, 'lib', 'dynamic-host-body.txt'), wrapBody(coreSource('lib/host-core.js'), hostAdapter))
writeFileSync(join(root, 'lib', 'dynamic-client-body.txt'), wrapBody(coreSource('lib/client-core.js'), clientAdapter))

console.log('generated lib/dynamic-host-body.txt and lib/dynamic-client-body.txt')
