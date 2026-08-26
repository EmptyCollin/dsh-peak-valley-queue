// scripts/smoke-bundle.mjs — verify lib/client.bundle.js:
//   1. self-registers via window.__ModuleLoader__.load({ id, factory }),
//   2. the factory exports the cordis client plugin shape (name/inject/apply),
//   3. apply(ctx) does NOT throw with a mocked ctx — both with and without
//      ctx.betterSidebar (the fallback path that previously killed the boot
//      with a single-slot "details" priority conflict must now register on the
//      additive composer dock instead).
// Run after build-bundle.mjs: node scripts/smoke-bundle.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const code = readFileSync(join(root, 'lib', 'client.bundle.js'), 'utf8')

const sandbox = { console, window: {} }
sandbox.window.__ModuleLoader__ = { load(entry) { sandbox.__loaded = entry } }
vm.createContext(sandbox)
vm.runInContext(code, sandbox)

const entry = sandbox.__loaded
if (!entry) throw new Error('FAIL: bundle did not call __ModuleLoader__.load')
if (entry.id !== 'dsh-peak-valley-queue') throw new Error('FAIL: registered id ' + entry.id)
if (typeof entry.factory !== 'function') throw new Error('FAIL: factory missing')
const plugin = entry.factory((spec) => (spec === 'react' ? {} : (() => { throw new Error('unexpected require(' + spec + ')') })()))
if (plugin.name !== 'dsh-peak-valley-queue') throw new Error('FAIL: name ' + plugin.name)
if (!Array.isArray(plugin.inject) || !plugin.inject.includes('timer')) throw new Error('FAIL: inject')
if (typeof plugin.apply !== 'function') throw new Error('FAIL: apply')

// ---------- apply-time harness with a mocked ctx ----------
function makeCtx(betterSidebar) {
  const registered = []
  const effects = []
  const tabCalls = { registerTab: [], openTab: [], closeTab: [] }
  const slots = {
    inject(name, cb) { cb() }, // simulate the slot already being declared
    register(opts, render) {
      if (opts.name === 'details') throw new Error('simulated single-slot "details" conflict')
      registered.push({ name: opts.name, id: opts.id, order: opts.order, render: !!render })
    },
  }
  const bs = betterSidebar
    ? {
        registerTab(d) { tabCalls.registerTab.push(d) },
        openTab(s) { tabCalls.openTab.push(s) },
        closeTab(id) { tabCalls.closeTab.push(id) },
      }
    : undefined
  return {
    get(name) {
      if (name === 'slots') return slots
      if (name === 'layout') return { openDetails() {} }
      if (name === 'betterSidebar') return bs
      return undefined
    },
    effect(cb) { effects.push(cb()) }, // real cordis runs the effect callback immediately; keep its cleanup
    interval() {},
    on() {},
    __registered: registered,
    __effects: effects,
    __tabCalls: tabCalls,
  }
}

// Scenario A: no betterSidebar -> additive dock fallback, must not throw.
{
  const ctx = makeCtx(false)
  plugin.apply(ctx)
  const names = ctx.__registered.map((r) => r.name).sort()
  const expect = ['conversation.input.dock', 'conversation.input.left', 'conversation.session.header.utilities']
  for (const n of expect) {
    if (!names.includes(n)) throw new Error('FAIL(no-bs): missing slot registration ' + n)
  }
  if (names.includes('details')) throw new Error('FAIL(no-bs): registered on single-slot "details"')
  if (ctx.__effects.length !== 0) throw new Error('FAIL(no-bs): unexpected ctx.effect')
  console.log('smoke: apply OK (no betterSidebar) — slots:', names.join(', '))
}

// Scenario B: betterSidebar present -> tab registration path, cleanup closes tab.
{
  const ctx = makeCtx(true)
  plugin.apply(ctx)
  if (ctx.__tabCalls.registerTab.length !== 1) throw new Error('FAIL(bs): registerTab not called once')
  const descriptor = ctx.__tabCalls.registerTab[0]
  if (descriptor.id !== 'pvq-queue') throw new Error('FAIL(bs): tab id ' + descriptor.id)
  if (typeof descriptor.component !== 'function') throw new Error('FAIL(bs): tab component missing')
  if (ctx.__tabCalls.openTab.length !== 1 || ctx.__tabCalls.openTab[0].type !== 'pvq-queue') throw new Error('FAIL(bs): openTab not called with pvq-queue')
  if (ctx.__effects.length !== 1) throw new Error('FAIL(bs): ctx.effect not registered once')
  const cleanup = ctx.__effects[0]
  if (typeof cleanup !== 'function') throw new Error('FAIL(bs): effect did not return cleanup')
  cleanup()
  if (ctx.__tabCalls.closeTab.length !== 1 || ctx.__tabCalls.closeTab[0] !== 'pvq-queue') throw new Error('FAIL(bs): cleanup did not closeTab')
  console.log('smoke: apply OK (betterSidebar) — tab registered/opened, cleanup closes it')
}

console.log('smoke-bundle: ALL PASS')
