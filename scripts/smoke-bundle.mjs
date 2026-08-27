// scripts/smoke-bundle.mjs — verify lib/client.bundle.js:
//   1. self-registers via window.__ModuleLoader__.load({ id, factory }),
//   2. the factory exports the cordis client plugin shape (name/inject/apply),
//   3. apply(ctx) does NOT throw with a mocked ctx:
//      - without any sidebar service -> the plugin builds its own floating
//        sidebar on shell.overlay (default OFF: no tab/panel opened),
//      - with a sidebar service -> registers a tab descriptor but does NOT
//        open it until the queue is enabled,
//      - late sidebar appearance migrates float -> tab (float disposed),
//        sidebar disappearance migrates back (tab closed).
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
    effect(cb) { effects.push(cb()) },
    interval(fn) { intervalFns.push(fn) },
    on() {},
    __setBs(v) { bs = v },
    __registered: registered,
    __effects: effects,
    __intervalFns: intervalFns,
    __tabCalls: tabCalls,
  }
}

// Scenario A: no sidebar service -> self-built floating sidebar on
// shell.overlay; queue default OFF (nothing opened).
{
  const ctx = makeCtx(false)
  plugin.apply(ctx)
  const names = ctx.__registered.map((r) => r.name).sort()
  const expect = ['conversation.input.left', 'conversation.session.header.utilities', 'shell.overlay']
  for (const n of expect) {
    if (!names.includes(n)) throw new Error('FAIL(no-sidebar): missing slot registration ' + n)
  }
  if (names.includes('conversation.input.dock')) throw new Error('FAIL(no-sidebar): stale composer dock registered')
  if (ctx.__tabCalls.openTab.length !== 0) throw new Error('FAIL(no-sidebar): panel opened while queue is off')
  if (ctx.__effects.length !== 0) throw new Error('FAIL(no-sidebar): unexpected ctx.effect')
  console.log('smoke: apply OK (no sidebar) — self-built floating sidebar on shell.overlay, nothing opened')
}

// Scenario B: sidebar service present -> tab descriptor registered, NOT opened
// (queue is off by default).
{
  const ctx = makeCtx(true)
  plugin.apply(ctx)
  if (ctx.__tabCalls.registerTab.length !== 1) throw new Error('FAIL(bs): registerTab not called once')
  const descriptor = ctx.__tabCalls.registerTab[0]
  if (descriptor.id !== 'pvq-queue') throw new Error('FAIL(bs): tab id ' + descriptor.id)
  if (typeof descriptor.component !== 'function') throw new Error('FAIL(bs): tab component missing')
  if (ctx.__tabCalls.openTab.length !== 0) throw new Error('FAIL(bs): tab opened while queue is off')
  if (ctx.__effects.length !== 0) throw new Error('FAIL(bs): unexpected ctx.effect')
  console.log('smoke: apply OK (sidebar) — tab descriptor registered, not opened (queue off)')
}

// Scenario C: late migration — sidebar appears AFTER apply (load order).
// float -> tab (float entry disposed, tab registered); then sidebar
// disappears again -> tab closed, float fallback restored.
{
  const ctx = makeCtx(false)
  plugin.apply(ctx)
  const floatEntry = ctx.__registered.find((r) => r.name === 'shell.overlay')
  if (!floatEntry) throw new Error('FAIL(migrate): floating sidebar not registered without a sidebar service')
  ctx.__setBs({
    registerTab(d) { ctx.__tabCalls.registerTab.push(d) },
    openTab(s) { ctx.__tabCalls.openTab.push(s) },
    closeTab(id) { ctx.__tabCalls.closeTab.push(id) },
  })
  const fn = ctx.__intervalFns[0]
  if (typeof fn !== 'function') throw new Error('FAIL(migrate): poll interval not registered')
  await fn() // refresh() (RPC unavailable -> caught) + updatePanelMode() + notifyCheck()
  if (!floatEntry.disposed) throw new Error('FAIL(migrate): float sidebar NOT disposed after sidebar appears')
  if (ctx.__tabCalls.registerTab.length !== 1) throw new Error('FAIL(migrate): tab not registered after migration')
  ctx.__setBs(undefined)
  await fn()
  if (ctx.__tabCalls.closeTab.length !== 1 || ctx.__tabCalls.closeTab[0] !== 'pvq-queue') throw new Error('FAIL(migrate): tab not closed when sidebar disappears')
  const floats = ctx.__registered.filter((r) => r.name === 'shell.overlay')
  if (floats.length !== 2 || !floats[0].disposed || floats[1].disposed) throw new Error('FAIL(migrate): float fallback not re-registered cleanly')
  console.log('smoke: migration OK — float -> tab -> float, entries disposed/closed cleanly')
}

console.log('smoke-bundle: ALL PASS')
