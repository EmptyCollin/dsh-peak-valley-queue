/**
 * Host-core regression smoke test (no DSH runtime needed).
 *
 * Drives createHostCore() with a mock ctx / io / agents / shell and verifies
 * the queue lifecycle end to end, with special focus on the inflation bug:
 * a task we dispatch ourselves (source.rpcId "pvq:...") must NOT be
 * intercepted, removed from the inbox and re-queued — that loop grew the
 * queue by one copy per dispatch cycle and starved the real task.
 *
 * Run:  node scripts/smoke-host.mjs
 */
import { createHostCore } from '../lib/host-core.js'

let failures = 0
let checks = 0
function ok(cond, label) {
  checks++
  if (cond) {
    console.log('  PASS  ' + label)
  } else {
    failures++
    console.error('  FAIL  ' + label)
  }
}

function makeHarness() {
  const listeners = {}
  const intervals = []
  let sessionAgent = null
  const notifyRuns = []

  const fire = (event, ...args) => {
    const fns = listeners[event] || []
    for (const fn of fns.slice()) {
      try { fn(...args) } catch (e) { console.error('[mock] listener ' + event + ' threw:', e) }
    }
  }

  const inbox = {
    items: [],
    nextTurn: [], // mirrors the real Inbox's pending lists (rehydrated after restart)
    nextStep: [],
    remove(id) {
      const i = this.items.findIndex((x) => x && x.id === id)
      if (i >= 0) this.items.splice(i, 1)
      for (const list of [this.nextTurn, this.nextStep]) {
        const j = list.findIndex((x) => x && x.id === id)
        if (j >= 0) list.splice(j, 1)
      }
      return i >= 0
    },
  }

  const agent = {
    id: 'sid-1',
    status: 'idle',
    inbox,
    followupCalls: 0,
    injectCalls: 0,
    followup(msg) {
      this.followupCalls++
      if (this.throwFollowupOnce) {
        const err = this.throwFollowupOnce
        this.throwFollowupOnce = null
        throw new Error(err)
      }
      // The real runtime marks the agent busy and inserts the message into the
      // inbox, which fires inbox-inserted; simulate both so the isOurs guard
      // and the status tracking see exactly what production sees.
      this.status = 'running'
      fire('agent/status', { agent: this, status: 'running' })
      inbox.items.push(msg)
      inbox.nextTurn.push(msg)
      fire('agent/inbox/inserted', { agent: this, message: msg })
    },
    inject() { this.injectCalls++ },
  }
  sessionAgent = agent

  // Second mock agent (sid-2) for per-session independence tests.
  const inbox2 = {
    items: [],
    nextTurn: [],
    nextStep: [],
    remove(id) {
      const i = this.items.findIndex((x) => x && x.id === id)
      if (i >= 0) this.items.splice(i, 1)
      for (const list of [this.nextTurn, this.nextStep]) {
        const j = list.findIndex((x) => x && x.id === id)
        if (j >= 0) list.splice(j, 1)
      }
      return i >= 0
    },
  }
  const agent2 = {
    id: 'sid-2',
    status: 'idle',
    inbox: inbox2,
    followupCalls: 0,
    injectCalls: 0,
    followup(msg) {
      this.followupCalls++
      if (this.throwFollowupOnce) {
        const err = this.throwFollowupOnce
        this.throwFollowupOnce = null
        throw new Error(err)
      }
      this.status = 'running'
      fire('agent/status', { agent: this, status: 'running' })
      inbox2.items.push(msg)
      inbox2.nextTurn.push(msg)
      fire('agent/inbox/inserted', { agent: this, message: msg })
    },
    inject() { this.injectCalls++ },
  }

  // Real runtime behaviour: a send first inserts the message into the agent
  // inbox, THEN fires agent/inbox/inserted.
  const insert = (msg) => {
    inbox.items.push(msg)
    inbox.nextTurn.push(msg)
    fire('agent/inbox/inserted', { agent, message: msg })
  }
  const insertFor = (ag, msg) => {
    ag.inbox.items.push(msg)
    ag.inbox.nextTurn.push(msg)
    fire('agent/inbox/inserted', { agent: ag, message: msg })
  }

  const agents = {
    get(id) {
      if (id === sessionAgent.id) return sessionAgent
      if (id === agent2.id) return agent2
      return undefined
    },
    list() {
      return [sessionAgent, agent2]
    },
  }

  const shell = {
    resolve(spec) { return spec },
    run(spec) {
      notifyRuns.push(spec)
      return Promise.resolve({ exitCode: 0, timedOut: false })
    },
  }

  // Minimal fs mock so restart/loadState regression tests can seed a state
  // file; an empty map keeps every pre-existing test's persistence a no-op.
  const fsMock = {
    stateFiles: {},
    async resolve(rel) { return rel },
    async stat(target) { return Object.prototype.hasOwnProperty.call(this.stateFiles, target) ? {} : null },
    async readText(target) { return this.stateFiles[target] },
    async writeText(target, text) { this.stateFiles[target] = text },
  }

  const ctx = {
    on(event, fn) { (listeners[event] = listeners[event] || []).push(fn) },
    interval(fn) { intervals.push(fn) },
    get(name) {
      if (name === 'agents') return agents
      if (name === 'shell') return shell
      if (name === 'fs') return fsMock
      return undefined // no sandboxPolicy -> persistence targets the mock map
    },
  }

  const handlers = {}
  const io = {
    handle(method, handler) { handlers[method] = handler },
  }

  createHostCore(ctx, io)

  const rpc = async (method, args) => {
    const h = handlers[method]
    if (!h) throw new Error('no handler for ' + method)
    return h(args || {})
  }

  return {
    fire, insert, insertFor, intervals, agent, agent2, agents, shell, notifyRuns, fs: fsMock,
    rpc,
    getState: () => rpc('get-state', {}),
    // Force a deterministic valley: empty peak windows (23:59->23:59) are
    // never active, and x=0 makes canAuto true for every minute of the day.
    setupValley: async () => {
      await rpc('set-peak', { start1: '23:59', end1: '23:59', start2: '23:59', end2: '23:59' })
      await rpc('set-x', { xMinutes: 0 })
    },
    userMessage: (id, text) => ({ id, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user', rpcId: undefined } }),
    claim: (msg, turn) => fire('agent/inbox/claimed', { agent, message: msg, turn }),
    status: (st) => fire('agent/status', { agent, status: st }),
    turnStopping: (turn) => fire('agent/turn-stopping', { agent, turn }),
    endTurn: (turn, reasonKind, reasonObj) => fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'turn/end', data: { turn, reason: { kind: reasonKind, ...(reasonObj || {}) } } }),
    agentError: (turn) => fire('agent/error', { agent, turn }),
  }
}

function fmt(s) {
  return { count: s.tasks.length, statuses: s.tasks.map((t) => t.status).join(','), inflight: s.inflightTaskId, paused: s.paused, reason: s.pausedReason, inbox: null }
}

console.log('== smoke-host: enqueue -> dispatch -> no self-re-enqueue -> done ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()

  // 1. user input enters the inbox -> intercepted, removed, queued once,
  //    and dispatched IMMEDIATELY (no wait for the 10s scheduler tick)
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  let s = await h.getState()
  ok(!h.agent.inbox.items.some((x) => x && x.id === 'm1'), 'user message removed from inbox after interception')
  ok(s.tasks.length === 1 && s.tasks[0].text === '任务一', 'user message queued exactly once (count=1)')
  ok(h.agent.followupCalls === 1 && s.tasks[0].status === 'running', 'input dispatched immediately in valley (no timer wait)')

  // 2. the scheduler tick is now a no-op (already inflight)
  h.intervals[0]()
  s = await h.getState()
  ok(h.agent.followupCalls === 1, 'exactly one followup dispatched')
  const dispatched = h.agent.inbox.items[0]
  ok(!!dispatched && dispatched.source && typeof dispatched.source.rpcId === 'string' && dispatched.source.rpcId.indexOf('pvq') === 0,
    'dispatched message carries pvq rpcId')
  ok(h.agent.inbox.items.length === 1, 'dispatched message stays in the inbox (NOT removed)')
  ok(s.tasks.length === 1, 'queue count still 1 after dispatch (no duplicate enqueue)')
  ok(s.tasks[0].status === 'running' && s.inflightTaskId === s.tasks[0].id, 'task marked running + inflight set')
  ok(h.agent.status === 'running', 'mock agent status running after dispatch (watchdog will not fire)')

  // 3. belt & braces: the inserted event fires AGAIN for the pvq message
  h.fire('agent/inbox/inserted', { agent: h.agent, message: dispatched })
  s = await h.getState()
  ok(s.tasks.length === 1 && h.agent.inbox.items.length === 1, 're-fired pvq inserted event is skipped (still 1 task, message intact)')

  // 4. claim + completed turn -> task removed from queue
  h.claim(dispatched, 7)
  s = await h.getState()
  ok(s.tasks.length === 1, 'inflight known after claim (turn 7)')
  h.endTurn(7, 'completed', {})
  s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'completed task removed from queue, not paused')
}

console.log('== smoke-host: failure pauses + drops new input + notify ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  await h.rpc('set-notify', { enabled: true, command: 'powershell -c "echo paused"' })

  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.intervals[0]()
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 1)
  h.agentError(1) // agent/error during turn -> errorSeen
  h.endTurn(1, 'error', { error: { message: 'boom' } })
  let s = await h.getState()
  ok(s.paused === true && s.pausedReason === 'task-failed', 'failure -> queue paused (reason task-failed)')
  ok(s.tasks.length === 1 && s.tasks[0].status === 'failed', 'failed task stays in queue with status failed')
  ok(h.notifyRuns.length === 1, 'notify command ran on pause')

  // paused -> new input is QUEUED (never silently dropped/sent)
  const m2 = h.userMessage('m2', '任务二')
  h.insert(m2)
  s = await h.getState()
  ok(s.tasks.length === 2 && !h.agent.inbox.items.some((x) => x && x.id === 'm2') && s.tasks[1].text === '任务二', 'input while paused is queued (not sent, not dropped)')

  // continue -> resumes and re-dispatches the failed task as pending
  await h.rpc('continue-queue', {})
  s = await h.getState()
  ok(s.paused === false && s.pausedReason === null, 'continue-queue clears pause')
  h.intervals[0]()
  s = await h.getState()
  ok(s.tasks.length === 2 && s.tasks[0].status === 'running', 'resumed task dispatched again as running (queued input waits behind)')
  ok(h.notifyRuns.length === 1, 'no extra notify on resume')
}

console.log('== smoke-host: peak window list (add/delete/empty/legacy) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-peak-windows', { windows: [{ start: '08:00', end: '09:00' }, { start: '13:00', end: '14:00' }, { start: '21:00', end: '22:00' }] })
  let s = await h.getState()
  ok(s.peakWindows.length === 3 && s.peakWindows[1].start === '13:00', 'three custom windows stored')
  const bad = await h.rpc('set-peak-windows', { windows: [{ start: '25:00', end: '09:00' }] })
  ok(bad.ok === false, 'invalid window entry rejected')
  s = await h.getState()
  ok(s.peakWindows.length === 3, 'rejected change keeps previous windows')
  await h.rpc('set-peak-windows', { windows: [] })
  s = await h.getState()
  ok(s.peakWindows.length === 0 && s.period.canAuto === true && s.period.inValley === true, 'empty window list -> always valley, canAuto true')
  await h.rpc('set-peak', { start1: '10:00', end1: '11:00', start2: '15:00', end2: '16:00' })
  s = await h.getState()
  ok(s.peakWindows.length === 2 && s.peakWindows[0].start === '10:00' && s.peakWindows[1].start === '15:00', 'legacy set-peak maps to two windows')
  // overlapping windows are allowed (for testing / usability)
  await h.rpc('set-peak-windows', { windows: [{ start: '08:00', end: '12:00' }, { start: '10:00', end: '14:00' }] })
  s = await h.getState()
  ok(s.peakWindows.length === 2 && s.peakWindows[1].start === '10:00', 'overlapping windows accepted and stored')
  ok(typeof s.period.secondsToNextValley === 'number' && s.period.secondsToNextValley >= 0, 'period reports secondsToNextValley')
}

console.log('== smoke-host: add-task via UI RPC ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  const r1 = await h.rpc('add-task', { text: '手动添加' })
  ok(r1.ok === false && r1.reason === 'disabled', 'add-task rejected while queue disabled')
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-peak-windows', { windows: [] }) // no peak -> never pauses
  const r2 = await h.rpc('add-task', { text: '  手动任务  ' })
  let s = await h.getState()
  ok(r2.ok === true && s.tasks.length === 1 && s.tasks[0].text === '手动任务', 'add-task enqueues trimmed text while enabled')
  const r3 = await h.rpc('add-task', { text: '' })
  ok(r3.ok === false, 'add-task rejects empty text')
  // paused -> add-task QUEUES (v16: manual adds are never rejected while paused)
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.intervals[0]()
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 1)
  h.endTurn(1, 'aborted', {})
  const r4 = await h.rpc('add-task', { text: '暂停时' })
  let s2 = await h.getState()
  ok(r4.ok === true && s2.tasks.length === 3 && s2.tasks[2].text === '暂停时' && s2.tasks[2].status === 'pending' && s2.paused === true && s2.inflightTaskId === null, 'add-task while paused -> queued and waiting (not rejected, not dispatched)')
}

console.log('== smoke-host: interrupt pauses ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.intervals[0]()
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 3)
  h.endTurn(3, 'aborted', {})
  const s = await h.getState()
  ok(s.paused === true && s.pausedReason === 'task-interrupted', 'aborted turn -> pause with reason task-interrupted')
  ok(s.tasks.length === 1 && s.tasks[0].status === 'interrupted', 'interrupted task marked and kept in queue')
}

console.log('== smoke-host: paused -> no dispatch even in valley ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.intervals[0]()
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 1)
  h.endTurn(1, 'aborted', {})
  h.intervals[0]()
  const s = await h.getState()
  ok(s.paused === true && h.agent.followupCalls === 1, 'while paused the scheduler does not dispatch')
}

console.log('== smoke-host: merge-task + reorder-tasks ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  // all-day peak -> canAuto false deterministically, regardless of clock/day
  await h.rpc('set-peak-days', { daily: true })
  await h.rpc('set-peak-windows', { windows: [{ start: '00:00', end: '23:59' }] })
  await h.rpc('set-x', { xMinutes: 30 })
  await h.rpc('add-task', { text: '任务A' })
  await h.rpc('add-task', { text: '任务B' })
  await h.rpc('add-task', { text: '任务C' })
  let s = await h.getState()
  ok(s.tasks.length === 3 && s.tasks.every(t => t.status === 'pending'), 'three tasks queued and pending (not auto-dispatched)')
  const r = await h.rpc('merge-task', { id: s.tasks[0].id })
  s = await h.getState()
  ok(r.ok === true && s.tasks.length === 2 && s.tasks[0].text === '任务A\n任务B' && s.tasks[1].text === '任务C', 'merge appends next text onto current and removes next')
  const r2 = await h.rpc('merge-task', { id: s.tasks[1].id })
  ok(r2.ok === false && r2.reason === 'no-next', 'last item merge rejected')
  const ids = s.tasks.map(t => t.id).reverse()
  await h.rpc('reorder-tasks', { ids })
  s = await h.getState()
  ok(s.tasks[0].text === '任务C' && s.tasks[1].text === '任务A\n任务B', 'reorder-tasks applies the given order')
  // dispatch manually via send-task (bypasses canAuto), then merge the inflight item -> busy
  await h.rpc('send-task', { id: s.tasks[0].id })
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 5)
  const r3 = await h.rpc('merge-task', { id: s.tasks[0].id })
  ok(r3.ok === false && r3.reason === 'busy', 'merge of the inflight task rejected')
}

console.log('== smoke-host: preview-period flip detection + immediate dispatch after flip ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-peak-days', { daily: true })
  // all-day peak -> the current time IS peak (deterministic regardless of clock)
  await h.rpc('set-peak-windows', { windows: [{ start: '00:00', end: '23:59' }] })
  await h.rpc('set-x', { xMinutes: 30 })
  await h.rpc('add-task', { text: '任务A' }) // in peak -> NOT auto-dispatched
  let s = await h.getState()
  ok(s.period.inPeak === true && s.tasks.length === 1 && s.tasks[0].status === 'pending', 'all-day window -> in peak, added task stays pending')
  const p1 = await h.rpc('preview-period', { windows: [] })
  ok(p1.ok === true && p1.wasPeak === true && p1.nowValley === true && p1.canAuto === true && p1.queued === 1, 'preview detects peak->valley flip with queued task')
  s = await h.getState()
  ok(s.peakWindows.length === 1 && s.tasks.length === 1 && s.tasks[0].status === 'pending', 'preview did not mutate real state')
  // a preview that stays in peak must NOT flag a flip
  const p2 = await h.rpc('preview-period', { windows: [{ start: '00:00', end: '23:59' }] })
  ok(p2.ok === true && p2.wasPeak === true && p2.nowValley === false, 'preview does not flag when still in peak')
  // apply the flip for real -> queued task dispatches immediately (no timer wait)
  await h.rpc('set-peak-windows', { windows: [] })
  s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'running', 'after flip to valley, queued task dispatched immediately')
}

console.log('== smoke-host: completion via agent/status backstop (missed turn/end) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  // claim arrives with a NORMALIZED message id (the loop rewrites ids) —
  // the turn must still be recorded
  h.fire('agent/inbox/claimed', { agent: h.agent, message: { id: 'rewritten-id', role: 'user', content: [] }, turn: 11 })
  let s = await h.getState()
  ok(s.tasks.length === 1 && s.inflightTaskId !== null, 'claim with rewritten message id still tracked')
  // NO turn/end event at all — only the agent flipping idle
  h.status('idle')
  await new Promise((r) => setTimeout(r, 1500))
  s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'agent idle backstop settles the completed task (queue not blocked)')
  // the next task auto-dispatches right after
  await h.rpc('add-task', { text: '任务二' })
  h.intervals[0]()
  s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'running', 'next task auto-dispatched after settle')
}

console.log('== smoke-host: stale idle right after dispatch is ignored (race fix) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch; task unclaimed, fresh
  // an idle event from the PREVIOUS turn arrives while this task is still
  // starting -> must NOT settle it (previously raced into wrong delete/interrupt)
  h.status('idle')
  await new Promise((r) => setTimeout(r, 1500))
  let s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'running' && !s.paused, 'stale idle right after dispatch does NOT settle the fresh task')
  // a 'running' status cancels any pending idle settle
  h.status('running')
  h.status('idle')
  await new Promise((r) => setTimeout(r, 1500))
  s = await h.getState()
  ok(s.tasks.length === 1 && s.inflightTaskId !== null, 'running -> idle with claimed turn still tracked for settle')
}

console.log('== smoke-host: unclaimed task + idle beyond grace -> completed (removed, not blocked) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch; never claimed
  // simulate 20s elapsed without the turn ever opening
  const realNow = Date.now
  Date.now = () => realNow() + 20000
  h.status('idle')
  await new Promise((r) => setTimeout(r, 1500))
  Date.now = realNow
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'idle beyond grace -> task REMOVED as completed (no blocked pause, no re-run loop)')
}

console.log('== smoke-host: isOurs id-match (loop stripped source.rpcId) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // dispatch; the dispatched message now sits in the inbox
  const dispatched = h.agent.inbox.items[0]
  let s = await h.getState()
  ok(s.tasks.length === 1 && s.inflightTaskId !== null, 'task inflight after immediate dispatch')
  // the loop re-fires inserted for OUR message with source.rpcId STRIPPED —
  // only the message id matches the inflight message -> must NOT re-queue
  const stripped = { id: dispatched.id, role: 'user', content: [{ type: 'text', text: '任务一' }], source: { kind: 'user' } }
  h.fire('agent/inbox/inserted', { agent: h.agent, message: stripped })
  s = await h.getState()
  ok(s.tasks.length === 1, 'own dispatched message with stripped source is NOT re-queued (id match)')
  ok(h.agent.inbox.items.some((x) => x && x.id === dispatched.id), 'own dispatched message stays in inbox')
}

console.log('== smoke-host: completion via agent/turn-stopping (no turn/end, no idle) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch
  h.claim(h.agent.inbox.items[0], 21)
  h.turnStopping(21) // turn closes — but NO turn/end and NO status event arrive
  await new Promise((r) => setTimeout(r, 1500))
  let s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'turn-stopping settles the completed task without turn/end or idle')
  ok(s.diag && s.diag.turnStopping >= 1, 'get-state reports turn-stopping diagnostics')
  // next task still auto-dispatches after the settle
  await h.rpc('add-task', { text: '任务二' })
  s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'running', 'next task dispatched after turn-stopping settle')
}

console.log('== smoke-host: agent/error leak does NOT fail an idle-completed task ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch
  h.claim(h.agent.inbox.items[0], 31)
  // a stray agent/error arrives (turn/end never delivers in this runner)
  h.agentError(31)
  h.status('idle')
  await new Promise((r) => setTimeout(r, 1500))
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'stray agent/error does not flip the idle-completed task to failed (no pause)')
}

console.log('== smoke-host: turn/end error AFTER a reply -> completed (not failed) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch
  h.claim(h.agent.inbox.items[0], 41)
  // the turn answers -> assistant/message, then turn/end reports 'error'
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 41, step: 1, message: { content: [{ type: 'text', text: '收到测试1' }] } } })
  h.endTurn(41, 'error', { error: { message: 'post-reply hiccup' } })
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'turn/end error with a reply -> task REMOVED as completed (no fail, no pause)')
}

console.log('== smoke-host: reply arrives BEFORE claimed delivers the turn -> turn adopted, error end is completed ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch; NO claim -> inflight.turn stays null
  // the turn answers; claimed never fired, but the assistant/message carries the turn
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 42, step: 1, message: { content: [{ type: 'text', text: '收到测试2' }] } } })
  h.endTurn(42, 'error', { error: { message: 'post-reply hiccup' } })
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'reply with adopted turn -> REMOVED as completed (no fail)')
}

console.log('== smoke-host: no turn info on any event -> reply still completes ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // no claim
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { step: 1, message: { content: [{ type: 'text', text: '收到测试3' }] } } })
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'turn/end', data: { turn: null, reason: { kind: 'error', error: { message: 'boom' } } } })
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'null-turn reply -> REMOVED as completed (no fail)')
}

console.log('== smoke-host: inbox assistant insertion alone sets sawReply (session/event never delivered) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch; no claim, no session/event assistant/message
  h.insert({ id: 'a1', role: 'assistant', content: [{ type: 'text', text: '收到测试4' }] })
  h.endTurn(43, 'error', { error: { message: 'post-reply hiccup' } })
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'inbox assistant fallback -> REMOVED as completed (no fail)')
}

console.log('== smoke-host: assistant/message with a MISMATCHED turn still counts as the reply ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch
  h.claim(h.agent.inbox.items[0], 50) // claimed delivers turn 50
  // the reply event carries a DIFFERENT turn (or a turn object) -> must still mark sawReply
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 51, step: 1, message: { content: [{ type: 'text', text: '收到测试5' }] } } })
  h.endTurn(50, 'error', { error: { message: 'post-reply hiccup' } })
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'mismatched-turn reply -> REMOVED as completed (no fail)')
}

console.log('== smoke-host: error with NO reply anywhere still fails and pauses ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.endTurn(44, 'error', { error: { message: 'provider refused' } })
  const s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'failed' && s.paused === true, 'error with no reply -> FAILED and paused')
  ok(!!s.lastFail && s.lastFail.source === 'turn/end' && s.lastFail.reasonKind === 'error' && s.lastFail.sawReply === false && s.lastFail.error === 'provider refused', 'lastFail snapshot captures the failure forensics (src/rk/saw/error)')
}

console.log('== smoke-host: reentrancy at followup -> task RETRIED, never failed ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  h.agent.throwFollowupOnce = 'session append cannot reenter while another append is being published'
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // interceptor -> dispatch -> followup throws reentrancy -> retry in 100ms
  const s0 = await h.getState()
  ok(s0.tasks.length === 1 && !s0.paused, 'reentrant followup does NOT pause/fail the task')
  await new Promise((r) => setTimeout(r, 250))
  const s = await h.getState()
  ok(s.inflightTaskId !== null && !s.paused && s.tasks[0].status === 'running', 'after retry the task is dispatched (running), not failed')
  h.claim(h.agent.inbox.items[0], 61)
  h.endTurn(61, 'completed', {})
  await new Promise((r) => setTimeout(r, 50))
  const s2 = await h.getState()
  ok(s2.tasks.length === 0 && s2.inflightTaskId === null && !s2.paused, 'retried task completes normally and leaves the queue')
}

console.log('== smoke-host: reentrancy reported at turn/end -> task RETRIED, not failed ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 71)
  h.endTurn(71, 'error', { error: { message: 'session append cannot reenter while another append is being published' } })
  await new Promise((r) => setTimeout(r, 250))
  const s = await h.getState()
  ok(s.inflightTaskId !== null && !s.paused && s.tasks[0].status === 'running', 'turn/end reentrancy -> task re-dispatched, not failed/paused')
}

console.log('== smoke-host: non-reentrancy followup error -> failed with lastFail recorded ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  h.agent.throwFollowupOnce = 'boom at dispatch'
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  const s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'failed' && s.paused === true, 'non-reentrant followup error -> FAILED and paused')
  ok(!!s.lastFail && s.lastFail.source === 'fail' && s.lastFail.error === 'boom at dispatch', 'lastFail recorded for direct failTask path')
}

console.log('== smoke-host: approval/resume re-delivery of the SAME user message id is NOT double-queued ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-peak-windows', { windows: [] })
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // first delivery -> queued + dispatched
  let s = await h.getState()
  ok(s.tasks.length === 1, 'first delivery queued exactly once')
  h.insert(m1) // approval/resume re-delivers the SAME message object
  s = await h.getState()
  ok(s.tasks.length === 1 && h.agent.inbox.items.length === 1, 're-delivered same-id message is consumed but NOT re-queued')
}

console.log('== smoke-host: re-inserted dispatched copy (source normalized) after settle is NOT re-queued ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  const dispatched = h.agent.inbox.items[0]
  h.claim(dispatched, 81)
  h.endTurn(81, 'completed', {})
  let s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null, 'task completed and removed')
  // the loop re-delivers our dispatched copy with a normalized source (rpcId dropped)
  h.insert({ id: dispatched.id, role: 'user', content: [{ type: 'text', text: '任务一' }], source: { kind: 'user' } })
  s = await h.getState()
  ok(s.tasks.length === 0, 're-inserted dispatched copy (normalized source) is NOT re-queued')
}

console.log('== smoke-host: double-mount — message already consumed by another host is NOT re-queued ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  // A second host instance already took this message out of the inbox: the
  // real Inbox.remove returns FALSE (no throw) in that case, and this host
  // must skip enqueueing instead of adding a duplicate.
  h.insert(m1)
  const s = await h.getState()
  ok(s.tasks.length === 1, 'single-host flow queues exactly once (sanity)')
  h.fire('agent/inbox/inserted', { agent: h.agent, message: m1 }) // re-fired, already consumed
  const s2 = await h.getState()
  ok(s2.tasks.length === 1, 're-fired already-consumed message is NOT queued a second time (double-mount safe)')
}

console.log('== smoke-host: per-session queues are independent (multi-workspace) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-x', { xMinutes: 7 })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley() // sid-1: always valley, x=0
  await h.rpc('set-session', { sessionId: 'sid-2' })
  let s2 = await h.rpc('get-state', { sessionId: 'sid-2' })
  ok(s2 && s2.enabled === false && s2.tasks.length === 0 && s2.peakWindows.length === 2, 'session-2 starts with its OWN defaults (off) — independent of session-1')
  let s1 = await h.rpc('get-state', { sessionId: 'sid-1' })
  ok(s1 && s1.xMinutes === 0 && s1.enabled === true && s1.tasks.length === 0, 'session-1 config untouched by session-2 registration')
  // deterministic valley for session-2 as well
  await h.rpc('set-peak-windows', { windows: [], sessionId: 'sid-2' })
  await h.rpc('set-x', { xMinutes: 0, sessionId: 'sid-2' })
  await h.rpc('set-enabled', { enabled: true, sessionId: 'sid-2' })
  const m2 = h.userMessage('m2', '会话二任务')
  h.insertFor(h.agent2, m2)
  s2 = await h.rpc('get-state', { sessionId: 'sid-2' })
  ok(s2.tasks.length === 1 && s2.inflightTaskId !== null, 'session-2 input queued + dispatched in its own queue')
  s1 = await h.rpc('get-state', { sessionId: 'sid-1' })
  ok(s1.tasks.length === 0 && s1.inflightTaskId === null, 'session-1 queue stays empty (no cross-talk between sessions)')
}

console.log('== smoke-host: reply with dsh-todo marker -> task HELD as confirming, not completed ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 91)
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 91, message: { content: [{ type: 'text', text: '请确认方案：\n<!-- dsh-todo:start -->\n- [ ] 方案一\n- [ ] 方案二\n<!-- dsh-todo:end -->' }] } } })
  h.endTurn(91, 'completed', {})
  const s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'confirming' && s.paused === true && s.pausedReason === 'task-confirming', 'todo-marker reply -> task HELD as confirming + queue paused (not completed)')
  ok(Array.isArray(s.tasks[0].trace) && s.tasks[0].trace.length === 1 && s.tasks[0].trace[0].role === 'assistant', 'agent question recorded in the execution trace')
  ok(s.tasks[0].trace[0].text.indexOf('dsh-todo:start') < 0 && s.tasks[0].trace[0].text.indexOf('- [ ]') < 0, 'trace question has marker lines + checkbox prefixes stripped')
  ok(s.tasks[0].trace[0].text.indexOf('请确认方案') >= 0 && s.tasks[0].trace[0].text.indexOf('方案一') >= 0 && s.tasks[0].trace[0].text.indexOf('方案二') >= 0, 'trace keeps the title line and the clean list items')
}

console.log('== smoke-host: confirming task is NOT auto-run by continue; a pending follow-up dispatches ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 92)
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 92, message: { content: [{ type: 'text', text: '<!-- dsh-todo:start -->\n- [ ] 选择\n<!-- dsh-todo:end -->' }] } } })
  h.endTurn(92, 'completed', {})
  let s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'confirming' && s.paused === true, 'confirming hold active')
  await h.rpc('add-task', { text: '后续任务' }) // paused -> queued and waiting (v16)
  await h.rpc('continue-queue', {})
  s = await h.getState()
  ok(s.paused === false && s.tasks.length === 2 && s.tasks[0].status === 'confirming' && s.tasks[1].status === 'running', 'continue clears pause; confirming task NOT re-dispatched; pending follow-up dispatched instead')
}

console.log('== smoke-host: confirmation input merges into the held confirming task (NOT a new task) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 93)
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 93, message: { content: [{ type: 'text', text: '请选择：\n<!-- dsh-todo:start -->\n- [ ] 方案A\n- [ ] 方案B\n<!-- dsh-todo:end -->' }] } } })
  h.endTurn(93, 'completed', {})
  let s = await h.getState()
  ok(s.tasks.length === 1 && s.tasks[0].status === 'confirming' && s.paused && s.pausedReason === 'task-confirming', 'held as confirming + paused')
  // the user confirms through the dsh-todo panel: a new chat message arrives
  const m2 = h.userMessage('m2', '我选方案A')
  h.insert(m2)
  s = await h.getState()
  ok(s.tasks.length === 1 && s.paused === false, 'confirmation did NOT create a new task; pause cleared')
  ok(s.inflightTaskId !== null && s.tasks[0].status === 'running' && s.tasks[0].text.indexOf('[用户确认]') < 0, 'task text stays original (confirmation NOT mixed into it)')
  ok(Array.isArray(s.tasks[0].trace) && s.tasks[0].trace.length === 2 && s.tasks[0].trace[0].role === 'assistant' && s.tasks[0].trace[0].text.indexOf('dsh-todo:start') < 0 && s.tasks[0].trace[0].text.indexOf('方案A') >= 0 && s.tasks[0].trace[1].role === 'user' && s.tasks[0].trace[1].text === '我选方案A', 'Q&A round recorded in the execution trace (cleaned question + user answer)')
  ok(h.agent.inbox.items.some(x => x.id === 'm2'), 'the confirmation message stays in the inbox (visible in chat)')
  // the agent answers the confirmation directly; the turn completes the task
  h.claim(m2, 94)
  h.endTurn(94, 'completed', {})
  s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'task completed and removed after the confirmation turn')
}

console.log('== smoke-host: panel-composed confirmation answer has its wrapper stripped in the trace ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 95)
  h.fire('session/event', 'dsh', { id: 'sid-1' }, { type: 'assistant/message', data: { turn: 95, message: { content: [{ type: 'text', text: '选择：\n<!-- dsh-todo:start -->\n- [ ] 方案A\n- [ ] 方案B\n<!-- dsh-todo:end -->' }] } } })
  h.endTurn(95, 'completed', {})
  // the todo panel composes the answer as 关于"标题"，我决定执行以下内容：N. 条目
  const m2 = h.userMessage('m2', '关于“选择”，我决定执行以下内容：\n1. 方案A')
  h.insert(m2)
  const s = await h.getState()
  ok(Array.isArray(s.tasks[0].trace) && s.tasks[0].trace.length === 2 && s.tasks[0].trace[1].role === 'user', 'user answer recorded in the trace')
  ok(s.tasks[0].trace[1].text.indexOf('我决定执行以下内容') < 0 && s.tasks[0].trace[1].text.indexOf('关于') < 0, 'panel wrapper stripped from the trace answer')
  ok(s.tasks[0].trace[1].text.indexOf('方案A') >= 0, 'chosen item kept in the trace answer')
}

console.log('== smoke-host: reload-state re-reads the session file (no crash, bucket kept) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-x', { xMinutes: 5 })
  const r = await h.rpc('reload-state', { sessionId: 'sid-1' })
  const s = await h.rpc('get-state', { sessionId: 'sid-1' })
  ok(r && r.ok === true && r.adopted === 'sid-1', 'reload-state returns ok for a known session')
  ok(s && s.enabled === true && s.xMinutes === 5, 'bucket state survives reload (mock has no fs -> file read is a no-op, in-memory state kept)')
}

console.log('== smoke-host: force-settle last-resort cleanup ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.rpc('set-x', { xMinutes: 1440 }) // canAuto false -> stays pending
  await h.rpc('add-task', { text: '任务一' })
  await h.rpc('send-task', { id: (await h.getState()).tasks[0].id }) // dispatch
  let s = await h.getState()
  ok(s.inflightTaskId !== null && s.inflightSince != null, 'inflight task tracked with dispatchedAt exposed')
  const r = await h.rpc('force-settle', { id: s.tasks[0].id })
  s = await h.getState()
  ok(r.ok === true && s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'force-settle removes the stuck task without pausing')
  const r2 = await h.rpc('force-settle', { id: 'nope' })
  ok(r2.ok === true && r2.settled === false, 'force-settle with no inflight is a safe no-op')
}

console.log('== smoke-host: switch off -> input passes through ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  const m1 = h.userMessage('m1', '普通消息')
  h.insert(m1)
  ok(h.agent.inbox.items.length === 1, 'switch off -> user input untouched (stays in inbox)')
  const s = await h.getState()
  ok(s.tasks.length === 0, 'switch off -> nothing queued')
}

console.log('== smoke-host: restart replay — stale pvq- inbox message is swept at set-session ==')
{
  const h = makeHarness()
  // Simulate a session resumed after restart: the agent inbox was rehydrated
  // with a dispatched-task message left pending at shutdown (rpcId "pvq:...").
  // pvq must remove it so the agent loop never processes it (the auto-send the
  // user reported) while the queue switch is OFF.
  h.agent.inbox.nextTurn.push({
    id: 'pvq-tdeadbeef000001', role: 'user',
    content: [{ type: 'text', text: '重启前遗留的任务' }],
    source: { kind: 'user', rpcId: 'pvq:tdeadbeef000001' },
  })
  h.agent.inbox.nextTurn.push({
    id: 'real-user-msg', role: 'user',
    content: [{ type: 'text', text: '普通消息' }],
    source: { kind: 'user', rpcId: undefined },
  })
  await h.rpc('set-session', { sessionId: 'sid-1' })
  ok(!h.agent.inbox.nextTurn.some(x => x && x.id === 'pvq-tdeadbeef000001'), 'stale pvq- message removed from inbox at set-session (no auto-send)')
  ok(h.agent.inbox.nextTurn.some(x => x && x.id === 'real-user-msg'), 'unrelated pending user message untouched by the sweep')
  const s = await h.getState()
  ok(s.tasks.length === 0 && s.enabled === false, 'switch stays OFF after restart; nothing queued/dispatched')
}

console.log('== smoke-host: restart replay — stale pvq- message re-inserted while switch OFF is removed, not auto-sent ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' }) // switch off, empty queue
  // the harness re-publishes the leftover dispatched message after restart
  h.insert({
    id: 'pvq-tdeadbeef000002', role: 'user',
    content: [{ type: 'text', text: '重启前遗留的任务' }],
    source: { kind: 'user', rpcId: 'pvq:tdeadbeef000002' },
  })
  ok(!h.agent.inbox.items.some(x => x && x.id === 'pvq-tdeadbeef000002'), 'replayed stale pvq- message removed from inbox while switch OFF')
  const s = await h.getState()
  ok(s.tasks.length === 0, 'replayed stale pvq- message NOT queued')
}

console.log('== smoke-host: replay with NORMALIZED source (rpcId stripped) is still swept by message-id prefix ==')
{
  const h = makeHarness()
  // The loop can normalize source.rpcId away when it replays a stale dispatch;
  // the "pvq-" message-id prefix must still identify it as ours (NOT a new
  // user input) so it is removed instead of re-queued/re-run.
  await h.rpc('set-session', { sessionId: 'sid-1' })
  h.insert({
    id: 'pvq-tdeadbeef000003', role: 'user',
    content: [{ type: 'text', text: '老版本重复派发的任务' }],
    source: { kind: 'user' }, // rpcId stripped by the loop
  })
  ok(!h.agent.inbox.items.some(x => x && x.id === 'pvq-tdeadbeef000003'), 'normalized-source pvq- replay removed from inbox (id prefix match)')
  let s = await h.getState()
  ok(s.tasks.length === 0, 'normalized-source pvq- replay NOT re-queued')
  // same via the sweep path (pending list, no inserted event)
  h.agent.inbox.nextTurn.push({
    id: 'pvq-tdeadbeef000004', role: 'user',
    content: [{ type: 'text', text: '重水合遗留' }],
    source: { kind: 'user' },
  })
  h.intervals[0]()
  ok(!h.agent.inbox.nextTurn.some(x => x && x.id === 'pvq-tdeadbeef000004'), 'sweep removes normalized-source pvq- pending message')
  s = await h.getState()
  ok(s.tasks.length === 0, 'swept message not queued')
}

console.log('== smoke-host: scheduler sweep keeps the CURRENT inflight dispatch ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // immediate dispatch; the pvq- message is now pending in the inbox
  const dispatched = h.agent.inbox.items[0]
  ok(!!dispatched && dispatched.source.rpcId.indexOf('pvq') === 0, 'dispatched pvq- message pending in inbox')
  h.intervals[0]() // scheduler tick -> sweep must NOT remove the inflight dispatch
  ok(h.agent.inbox.nextTurn.some(x => x && x.id === dispatched.id), 'scheduler sweep keeps the CURRENT inflight dispatch message')
  ok(h.agent.followupCalls === 1 && h.agent.inbox.items.length === 1, 'still exactly one dispatch, message intact')
}

console.log('== smoke-host: restart — running/confirming tasks downgraded, stale confirming pause cleared ==')
{
  const h = makeHarness()
  h.fs.stateFiles['.dsh/peak-valley-queue/sid-1.json'] = JSON.stringify({
    version: 5, enabled: true, xMinutes: 30,
    peakWindows: [{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }],
    peakDays: 'weekdays', useLocalTime: true, utcOffsetHours: 8,
    strictMode: false, notifyEnabled: true, notifyCommand: '', notifyBrowser: true,
    paused: true, pausedReason: 'task-confirming',
    tasks: [
      { id: 't1', text: '执行中任务', createdAt: 1, status: 'running', error: null, trace: [] },
      { id: 't2', text: '待确认任务', createdAt: 2, status: 'confirming', error: null, trace: [] },
      { id: 't3', text: '排队任务', createdAt: 3, status: 'pending', error: null, trace: [] },
    ],
    inflightTaskId: null,
  })
  await h.rpc('set-session', { sessionId: 'sid-1' })
  const s = await h.getState()
  ok(s.enabled === false, 'switch OFF after restart regardless of persisted enabled=true')
  ok(s.paused === false && s.pausedReason === null, 'stale task-confirming pause cleared on restart (no input hijack)')
  const byId = Object.fromEntries(s.tasks.map(t => [t.id, t]))
  ok(byId.t1 && byId.t1.status === 'interrupted' && byId.t1.error === '服务重启，任务未完成', 'restored running task downgraded to interrupted')
  ok(byId.t2 && byId.t2.status === 'interrupted', 'restored confirming task downgraded to interrupted')
  ok(byId.t3 && byId.t3.status === 'pending', 'restored pending task stays queued')
  // the downgraded tasks must NEVER auto-dispatch — only 'pending' tasks run
  await h.rpc('set-peak-windows', { windows: [] }) // always valley
  await h.rpc('set-enabled', { enabled: true })
  let s2 = await h.getState()
  ok(h.agent.followupCalls === 1 && s2.inflightTaskId === byId.t3.id, 're-enable dispatches ONLY the pending task, never the downgraded mid-flight ones')
  // scheduleSave runs on an async chain — give it a tick before reading back
  await new Promise((r) => setTimeout(r, 30))
  const persisted = JSON.parse(h.fs.stateFiles['.dsh/peak-valley-queue/sid-1.json'])
  const p1 = persisted.tasks.find(t => t.id === 't1')
  const p2 = persisted.tasks.find(t => t.id === 't2')
  ok(p1 && p1.status === 'interrupted' && p2 && p2.status === 'interrupted', 'downgrade persisted to the state file (no stale hijack on the next restart either)')
}

console.log('== smoke-host: restart — a pending task auto-dispatches ONLY after the user enables the queue ==')
{
  const h = makeHarness()
  h.fs.stateFiles['.dsh/peak-valley-queue/sid-1.json'] = JSON.stringify({
    version: 5, enabled: true, xMinutes: 0,
    peakWindows: [], peakDays: 'weekdays', useLocalTime: true, utcOffsetHours: 8,
    strictMode: false, notifyEnabled: true, notifyCommand: '', notifyBrowser: true,
    paused: false, pausedReason: null,
    tasks: [{ id: 'tp1', text: '重启前排队任务', createdAt: 1, status: 'pending', error: null, trace: [] }],
    inflightTaskId: null,
  })
  await h.rpc('set-session', { sessionId: 'sid-1' })
  let s = await h.getState()
  ok(s.enabled === false && h.agent.followupCalls === 0, 'restart with queue OFF -> restored pending task does NOT dispatch')
  h.intervals[0]() // scheduler ticks do not dispatch while OFF
  ok(h.agent.followupCalls === 0, 'scheduler does not dispatch while switch OFF')
  await h.rpc('set-enabled', { enabled: true }) // user deliberately enables
  s = await h.getState()
  ok(h.agent.followupCalls === 1 && s.tasks.length === 1 && s.tasks[0].status === 'running', 'user enabling the queue dispatches the restored pending task (expected)')
}

console.log('== smoke-host: global sweep covers agents without a bucket (boot backstop) ==')
{
  const h = makeHarness()
  // A session resumed at boot whose client has NOT registered yet (no bucket):
  // its rehydrated stale pvq- message must be removed by the global sweep.
  h.agent.inbox.nextTurn.push({
    id: 'pvq-tboot00000001', role: 'user',
    content: [{ type: 'text', text: '重启遗留' }],
    source: { kind: 'user', rpcId: 'pvq:tboot00000001' },
  })
  h.intervals[0]() // global sweep runs on the scheduler tick without any set-session
  ok(!h.agent.inbox.nextTurn.some(x => x && x.id === 'pvq-tboot00000001'), 'global sweep removes stale pvq- message from an unregistered agent inbox')
  const s = await h.getState()
  ok(s === null || s.tasks.length === 0, 'nothing queued for an unregistered session')
}

console.log('== smoke-host: re-set-session does NOT reset a live inflight bucket (no resurrection/downgrade) ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1) // interception -> immediate dispatch (inflight)
  let s = await h.getState()
  ok(s.inflightTaskId !== null && s.tasks.length === 1 && s.tasks[0].status === 'running', 'task inflight after dispatch')
  // The client re-registers the session on every page refresh. While a task is
  // live this must NOT reload the file (which may still hold the pre-settle
  // state) — otherwise the running task gets resurrected/downgraded.
  await h.rpc('set-session', { sessionId: 'sid-1' })
  s = await h.getState()
  ok(s.inflightTaskId !== null && s.tasks.length === 1 && s.tasks[0].status === 'running' && !s.paused && !s.tasks[0].error,
    're-set-session preserves the live inflight task (no reset, no 服务重启 downgrade)')
  ok(h.agent.followupCalls === 1, 'no re-dispatch after re-registration')
  // ...and the turn still completes and removes the task afterwards
  h.claim(h.agent.inbox.items[0], 99)
  h.endTurn(99, 'completed', {})
  s = await h.getState()
  ok(s.tasks.length === 0 && s.inflightTaskId === null && !s.paused, 'completed turn still settles and removes the task after re-registration')
}

console.log('== smoke-host: completion signals are recorded in the settleTrace diagnostic ==')
{
  const h = makeHarness()
  await h.rpc('set-session', { sessionId: 'sid-1' })
  await h.rpc('set-enabled', { enabled: true })
  await h.setupValley()
  const m1 = h.userMessage('m1', '任务一')
  h.insert(m1)
  h.claim(h.agent.inbox.items[0], 7)
  h.endTurn(7, 'completed', {})
  const s = await h.getState()
  const kinds = (s.diag && s.diag.settleTrace ? s.diag.settleTrace.map(t => t.kind) : [])
  ok(kinds.indexOf('dispatch') >= 0 && kinds.indexOf('claimed') >= 0 && kinds.indexOf('turn/end') >= 0 && kinds.indexOf('settle') >= 0,
    'settleTrace records dispatch/claimed/turn-end/settle for a completed task')
}

console.log('')
if (failures > 0) {
  console.error('smoke-host: ' + failures + '/' + checks + ' checks FAILED')
  process.exit(1)
}
console.log('smoke-host: all ' + checks + ' checks passed')
