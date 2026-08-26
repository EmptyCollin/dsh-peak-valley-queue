// scripts/smoke-bundle.mjs — verify lib/client.bundle.js self-registers via
// window.__ModuleLoader__.load and its factory exports the cordis client plugin
// shape (name / inject / apply) WITHOUT touching a browser. Run after
// build-bundle.mjs: node scripts/smoke-bundle.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const code = readFileSync(join(root, 'lib', 'client.bundle.js'), 'utf8')

const sandbox = {
  console,
  window: {},
  require(spec) {
    if (spec === 'react') return {}
    throw new Error('unexpected require(' + spec + ')')
  },
}
sandbox.window.__ModuleLoader__ = {
  load(entry) { sandbox.__loaded = entry },
}
vm.createContext(sandbox)
vm.runInContext(code, sandbox)

const entry = sandbox.__loaded
if (!entry) throw new Error('FAIL: bundle did not call __ModuleLoader__.load')
if (entry.id !== 'dsh-peak-valley-queue') throw new Error('FAIL: registered id ' + entry.id)
if (typeof entry.factory !== 'function') throw new Error('FAIL: factory missing')

const mod = entry.factory(sandbox.require)
if (mod.name !== 'dsh-peak-valley-queue') throw new Error('FAIL: name ' + mod.name)
if (!Array.isArray(mod.inject) || !mod.inject.includes('timer')) throw new Error('FAIL: inject')
if (typeof mod.apply !== 'function') throw new Error('FAIL: apply')

console.log('smoke-bundle: OK — bundle registers id=dsh-peak-valley-queue, exports name/inject/apply')
