// scripts/smoke-bundle.mjs — verify lib/client.bundle.js:
//   1. self-registers via window.__ModuleLoader__.load({ id, factory }),
//   2. the factory exports the cordis client plugin shape (name/inject/apply),
//   3. apply(ctx) does NOT throw with a mocked ctx — with and without
//      ctx.betterSidebar (the fallback path that previously killed the boot
//      with a single-slot "details" priority conflict must now register on the
//      additive composer dock instead),
//   4. late better-sidebar migration disposes the dock fallback (no ghost
//      panel above the composer) and registers the tab.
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
// The slots mock mirrors the real contract: register() returns a disposer,
// inject(key, cb) runs cb synchronously (slot already declared) and returns a
// disposer that ALSO runs the register disposer — disposing the injection must
// actually remove the slot entry.
function makeCtx(betterSidebar) {
  const registered = []
  const effects = []
  const intervalFns = []
  const tabCalls = { registerTab: [], openTab: [], closeTab: [] }
  let bs = betterSidebar
    ? {
        registerTab(d) { tabCalls.registerTab.push(d) },
        openTab(s) { tabCalls.openTab.push(s) },
        closeTab(id) { tabCalls.closeTab.push(id) },
      }
    : undefined
  const slots = {
    inject(name, cb) {
      const before = registered.length
      const registerDisposer = cb() // callback calls register() -> pushes the entry, returns its disposer
      const entry = registered[before]
      if (!entry || entry.name !== name) throw new Error('mock: inject callback did not register ' + name)
      return () => {
        entry.disposed = true
        if (typeof registerDisposer === 'function') registerDisposer()
      }
    },
    register(opts, render) {
      if (opts.name === 'details') throw new Error('simulated single-slot "details" conflict')
      const entry = { name: opts.name, id: opts.id, order: opts.order, render: !!render, disposed: false }
      registered.push(entry)
      return () => { entry.disposed = true }
    },
  }
  return {
    get(name) {
      if (name === 'slots') return slots
      if (name === 'layout') return { openDetails() {} }
      if (name === 'betterSidebar') return bs
      return undefined
    },
    effect(cb) { effects.push(cb()) }, // real cordis runs the effect callback immediately; keep its cleanup
    interval(fn) { intervalFns.push(fn) },
    on() {},
    __setBs(v) { bs = v },
    __registered: registered,
    __effects: effects,
    __intervalFns: intervalFns,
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

// Scenario C: late migration — betterSidebar appears AFTER apply (load order).
// The dock fallback must be fully disposed (no ghost panel) and the tab
// registered in its place.
{
  const ctx = makeCtx(false)
  plugin.apply(ctx)
  const dock = ctx.__registered.find((r) => r.name === 'conversation.input.dock')
  if (!dock) throw new Error('FAIL(migrate): dock not registered without betterSidebar')
  const tabbs = {
    registerTab(d) { ctx.__tabCalls.registerTab.push(d) },
    openTab(s) { ctx.__tabCalls.openTab.push(s) },
    closeTab(id) { ctx.__tabCalls.closeTab.push(id) },
  }
  ctx.__setBs(tabbs)
  const fn = ctx.__intervalFns[0]
  if (typeof fn !== 'function') throw new Error('FAIL(migrate): poll interval not registered')
  await fn() // refresh() (RPC unavailable -> caught) + checkTab() + notifyCheck()
  if (!dock.disposed) throw new Error('FAIL(migrate): dock NOT disposed after migration (ghost panel above composer)')
  if (ctx.__tabCalls.registerTab.length !== 1) throw new Error('FAIL(migrate): tab not registered after migration')
  if (ctx.__effects.length !== 1) throw new Error('FAIL(migrate): tab effect missing')
  console.log('smoke: migration OK — dock disposed, tab registered')
}

console.log('smoke-bundle: ALL PASS')
