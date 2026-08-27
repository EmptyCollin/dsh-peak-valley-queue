/**
 * dsh-peak-valley-queue — SHARED HOST CORE (plain JS, no imports/exports inside
 * the body, so the dynamic-runner body can inline it verbatim).
 *
 * Peak/valley pricing task queue for the DeepSeek Harness:
 *   - while the switch is on, user input is intercepted at the moment it enters
 *     the agent inbox (agent/inbox/inserted) and queued instead of sent,
 *   - a scheduler dispatches queued tasks one at a time while the current time
 *     is inside the off-peak (valley) window with more than x minutes left
 *     before the next peak window,
 *   - completion is judged precisely from turn/end reasons
 *     (completed | aborted | error | max-tokens | blocked) plus agent/error,
 *   - optional strict mode injects a __TASK_DONE__ completion-marker contract,
 *   - queue + config persist to <workspaceRoot>/.dsh/peak-valley-queue/<sid>.json
 *     (owner session pinned via owner.json).
 *
 * The RPC layer is injected through `io.handle(method, handler)`:
 *   - static install  -> webServer POST /pvq/<method> routes (see lib/index.js),
 *   - dynamic runner  -> harness.handle (see the generated dynamic body).
 */

export function createHostCore(ctx, io, opts) {
  // Safety net: an apply-time throw must NEVER fail the loader entry (a static
  // entry that throws at apply takes the whole plugin-set down). Any failure
  // degrades to a log line instead.
  try {
  const agents = ctx.get('agents')
  // fs / shell / sandboxPolicy are fetched LAZILY: they may be mounted after
  // this plugin's apply() runs (boot order); capturing undefined at startup
  // silently disabled persistence. Re-read on every use instead.
  const fs = () => ctx.get('fs')
  const shell = () => ctx.get('shell')
  const sandboxPolicy = () => ctx.get('sandboxPolicy')

  let sessionId = null
  let inflight = null
  let writeChain = Promise.resolve()
  let ownerId = null
  let ownerLoaded = false

  // ---------- state ----------
  const defaults = () => ({
    version: 5,
    enabled: false,
    xMinutes: 30,
    // DeepSeek official peak rule: Beijing weekday 09:00-12:00 / 14:00-18:00.
    peakWindows: [
      { start: '09:00', end: '12:00' },
      { start: '14:00', end: '18:00' },
    ],
    peakDays: 'weekdays',
    useLocalTime: true,
    utcOffsetHours: 8,
    strictMode: false,
    notifyEnabled: true,
    notifyCommand: '',
    notifyBrowser: true,
    paused: false,
    pausedReason: null,
    tasks: [],
    inflightTaskId: null,
  })
  let state = defaults()

  // ---------- helpers ----------
  function evArgs(args) {
    if (args.length >= 2 && typeof args[0] === 'string') return Array.prototype.slice.call(args, 1)
    return Array.prototype.slice.call(args)
  }
  function numClamp(v, dflt, lo, hi) {
    const x = Number(v)
    return Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : dflt
  }
  function parseHM(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s))
    if (!m) return null
    const h = Number(m[1])
    const min = Number(m[2])
    if (h > 23 || min > 59) return null
    return h * 60 + min
  }
  function padHM(min) {
    return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')
  }
  // Normalize a peak-window list: raw array of {start,end} validated & padded,
  // falling back to the legacy two-window fields, then to the official default.
  // A valid EMPTY array is preserved (user chose "no peaks at all").
  function normWindows(raw, legacy) {
    if (Array.isArray(raw)) {
      const wins = raw
        .filter(w => w && typeof w.start === 'string' && typeof w.end === 'string' && parseHM(w.start) !== null && parseHM(w.end) !== null)
        .map(w => ({ start: padHM(parseHM(w.start)), end: padHM(parseHM(w.end)) }))
      if (wins.length === raw.length) return wins
      return null // invalid entries present -> caller decides
    }
    const a = parseHM(legacy && legacy.peak1Start)
    const b = parseHM(legacy && legacy.peak1End)
    const c = parseHM(legacy && legacy.peak2Start)
    const d2 = parseHM(legacy && legacy.peak2End)
    if (a !== null && b !== null) {
      const wins = [{ start: padHM(a), end: padHM(b) }]
      if (c !== null && d2 !== null) wins.push({ start: padHM(c), end: padHM(d2) })
      return wins
    }
    return defaults().peakWindows
  }
  function extractText(msg) {
    if (!msg || !Array.isArray(msg.content)) return ''
    return msg.content.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
  }

  // ---------- persistence ----------
  function queueDirSpec() {
    // Static install passes opts.storeBase (the DSH data dir, e.g. ~/.dsh)
    // so state NEVER lands in the user's workspace files (the web workspace
    // root is often the Desktop). Without it we fall back to
    // <workspaceRoot>/.dsh/peak-valley-queue for the dynamic/dev form.
    if (opts && opts.storeBase) {
      return { base: opts.storeBase, dir: 'peak-valley-queue' }
    }
    const dir = '.dsh/peak-valley-queue'
    const sp = sandboxPolicy()
    if (sp && typeof sp.workspaceRoot === 'string' && sp.workspaceRoot) {
      return { base: sp.workspaceRoot, dir }
    }
    return { base: null, dir }
  }
  function stateFileSpec() {
    const d = queueDirSpec()
    return { base: d.base, rel: d.dir + '/' + sessionId + '.json' }
  }
  function policyArg() {
    const sp = sandboxPolicy()
    if (!sp || typeof sp.resolve !== 'function') return undefined
    // Writes outside the workspace (the DSH data dir) need a wider policy.
    return opts && opts.storeBase ? sp.resolve({ mode: 'danger-full-access' }) : sp.resolve({})
  }
  async function resolveTarget(rel) {
    const d = queueDirSpec()
    return fs().resolve(rel, d.base ? { cwd: d.base } : undefined)
  }
  async function loadOwner() {
    if (ownerLoaded || !fs()) return
    ownerLoaded = true
    try {
      const target = await resolveTarget(queueDirSpec().dir + '/owner.json')
      const info = await fs().stat(target)
      if (!info) return
      const data = JSON.parse(await fs().readText(target))
      if (data && typeof data.sessionId === 'string') {
        ownerId = data.sessionId
      }
    } catch (e) {
      console.error('[pvq] owner load failed:', e)
    }
  }
  function saveOwner() {
    if (!fs() || !ownerId) return
    writeChain = writeChain.then(async () => {
      try {
        const target = await resolveTarget(queueDirSpec().dir + '/owner.json')
        await fs().writeText(target, JSON.stringify({ sessionId: ownerId }), undefined, undefined, policyArg())
      } catch (e) {
        console.error('[pvq] owner persist failed:', e)
      }
    })
  }
  async function loadState() {
    if (!fs() || !sessionId) return
    try {
      const spec = stateFileSpec()
      const target = await fs().resolve(spec.rel, spec.base ? { cwd: spec.base } : undefined)
      const info = await fs().stat(target)
      if (!info) return
      const text = await fs().readText(target)
      const data = JSON.parse(text)
      if (!data || typeof data !== 'object') return
      const tasks = Array.isArray(data.tasks)
        ? data.tasks.filter(t => t && typeof t.id === 'string' && typeof t.text === 'string').map(t => ({
            id: t.id,
            text: t.text,
            createdAt: typeof t.createdAt === 'number' ? t.createdAt : Date.now(),
            status: t.status === 'failed' ? 'failed' : (t.status === 'interrupted' ? 'interrupted' : 'pending'),
            error: typeof t.error === 'string' ? t.error : null,
          }))
        : []
      state = {
        enabled: data.enabled === true,
        xMinutes: numClamp(data.xMinutes, 30, 0, 1440),
        peakWindows: normWindows(data.peakWindows, data) || defaults().peakWindows,
        peakDays: data.peakDays === 'daily' ? 'daily' : 'weekdays',
        useLocalTime: data.useLocalTime !== false,
        utcOffsetHours: numClamp(data.utcOffsetHours, 8, -12, 14),
        strictMode: data.strictMode === true,
        notifyEnabled: data.notifyEnabled === true,
        notifyCommand: typeof data.notifyCommand === 'string' ? data.notifyCommand : '',
        notifyBrowser: data.notifyBrowser !== false,
        paused: data.paused === true,
        pausedReason: typeof data.pausedReason === 'string' ? data.pausedReason : null,
        tasks,
        inflightTaskId: null,
      }
      if (data.inflightTaskId) scheduleSave()
    } catch (e) {
      console.error('[pvq] load failed:', e)
    }
  }
  function scheduleSave() {
    if (!fs() || !sessionId) return
    writeChain = writeChain.then(async () => {
      try {
        const spec = stateFileSpec()
        const target = await fs().resolve(spec.rel, spec.base ? { cwd: spec.base } : undefined)
        await fs().writeText(target, JSON.stringify(state, null, 2), undefined, undefined, policyArg())
      } catch (e) {
        console.error('[pvq] persist failed:', e)
      }
    })
  }

  // ---------- time / peak-valley ----------
  // Official rule (api-docs.deepseek.com): peak = Beijing Mon-Fri 09:00-12:00
  // and 14:00-18:00; every other minute (weekends, lunch, nights) is off-peak.
  function isPeakDay(dow) {
    return state.peakDays === 'daily' || (dow >= 1 && dow <= 5)
  }
  function periodInfo() {
    const nowMs = Date.now()
    const d = new Date(nowMs)
    const clockMs = state.useLocalTime
      ? nowMs - d.getTimezoneOffset() * 60000
      : nowMs + state.utcOffsetHours * 3600000
    const clockDay = Math.floor(clockMs / 86400000)
    const clockMin = Math.floor((clockMs % 86400000) / 60000)
    const nowAbs = clockDay * 1440 + clockMin
    const dow = new Date(clockMs).getUTCDay()
    const wins = Array.isArray(state.peakWindows)
      ? state.peakWindows.filter(w => w && parseHM(w.start) !== null && parseHM(w.end) !== null)
        .map(w => ({ s: parseHM(w.start), e: parseHM(w.end) }))
      : []
    if (wins.length === 0) {
      // User configured no peak windows -> every minute is off-peak.
      return { inValley: true, inPeak: false, peakDay: isPeakDay(dow), nextPeakMs: nowMs, secondsToNextPeak: 0, secondsToNextValley: 0, canAuto: true }
    }
    const inWindow = (min, s, e) => (s <= e ? min >= s && min < e : min >= s || min < e)
    const peakDay = isPeakDay(dow)
    const inPeak = peakDay && wins.some(w => inWindow(clockMin, w.s, w.e))
    let nextPeakMin = null
    for (let k = 0; k < 8; k++) {
      const dayDow = (dow + k) % 7
      if (!isPeakDay(dayDow)) continue
      const base = (clockDay + k) * 1440
      for (const w of wins) {
        const b = base + w.s
        if (b > nowAbs && (nextPeakMin === null || b < nextPeakMin)) nextPeakMin = b
      }
      if (nextPeakMin !== null) break
    }
    if (nextPeakMin === null) nextPeakMin = nowAbs + 1
    const clockOffsetMs = clockMs - nowMs
    const nextPeakMs = nextPeakMin * 60000 - clockOffsetMs
    const secondsToNextPeak = Math.max(0, (nextPeakMs - nowMs) / 1000)
    // Next valley: while inside a peak, the valley starts when the LAST
    // overlapping window that currently contains us ends.
    let secondsToNextValley = 0
    if (inPeak) {
      let endMin = null
      for (const w of wins) {
        if (!inWindow(clockMin, w.s, w.e)) continue
        let m = clockDay * 1440 + w.e
        if (m <= nowAbs) m += 1440
        if (endMin === null || m > endMin) endMin = m
      }
      if (endMin !== null) {
        secondsToNextValley = Math.max(0, (endMin * 60000 - clockOffsetMs - nowMs) / 1000)
      }
    }
    return {
      inValley: !inPeak,
      inPeak,
      peakDay,
      nextPeakMs,
      secondsToNextPeak,
      secondsToNextValley,
      canAuto: !inPeak && secondsToNextPeak > state.xMinutes * 60,
    }
  }

  // ---------- queue ops ----------
  function nextTaskId() {
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  }
  function addTask(text) {
    const t = String(text || '').trim()
    if (!t) return null
    const task = { id: nextTaskId(), text: t, createdAt: Date.now(), status: 'pending', error: null }
    state.tasks.push(task)
    scheduleSave()
    return task
  }
  function removeTask(id) {
    const i = state.tasks.findIndex(t => t.id === id)
    if (i >= 0) {
      state.tasks.splice(i, 1)
      scheduleSave()
    }
  }
  function reinsertTask(task, index) {
    if (state.tasks.indexOf(task) < 0) {
      const at = typeof index === 'number' ? Math.max(0, Math.min(index, state.tasks.length)) : state.tasks.length
      state.tasks.splice(at, 0, task)
    }
  }
  function setPaused(reason) {
    if (!state.paused) {
      state.paused = true
      state.pausedReason = reason
      runNotify()
    }
  }
  function failTask(task, error, index) {
    task.status = 'failed'
    task.error = error
    reinsertTask(task, index)
    setPaused('task-failed')
    scheduleSave()
    lastFail = {
      at: Date.now(),
      source: 'fail',
      reasonKind: 'error',
      sawReply: false,
      turn: inflight ? inflight.turn : null,
      eventTurn: lastEventTurn,
      error,
    }
    console.log('[pvq] task failed: ' + task.id + ' -> ' + error)
  }
  function interruptTask(task, index, note, pauseReason) {
    task.status = 'interrupted'
    task.error = note
    reinsertTask(task, index)
    setPaused(pauseReason || 'task-interrupted')
    scheduleSave()
    console.log('[pvq] task interrupted: ' + task.id + ' -> ' + note)
  }
  // Optional shell command on pause (power-user escape hatch; may hit the
  // sandbox/approval flow — fire-and-forget, log-only, never blocks the queue).
  function runNotify() {
    if (!state.notifyEnabled) return
    if (!state.notifyCommand || !shell()) return
    try {
      const spec = shell().resolve({ command: state.notifyCommand, timeoutMs: 15000 })
      shell().run(spec).then(() => {}).catch((e) => {
        console.error('[pvq] notify run failed:', e)
      })
    } catch (e) {
      console.error('[pvq] notify failed:', e)
    }
  }

  // ---------- dispatch / settle / watchdog ----------
  function dispatchTask(task) {
    if (inflight) return false
    const agent = agents ? agents.get(sessionId) : undefined
    if (!agent) {
      failTask(task, '会话代理不可用')
      return false
    }
    task.status = 'running'
    task.error = null
    const index = state.tasks.indexOf(task)
    const messageId = 'pvq-' + task.id
    inflight = {
      taskId: task.id,
      messageId,
      agentId: agent.id,
      turn: null,
      errorSeen: false,
      sawReply: false,
      markerOk: !state.strictMode,
      markerNeedMore: false,
      task,
      index,
      dispatchedAt: Date.now(),
    }
    state.inflightTaskId = task.id
    scheduleSave()
    try {
      agent.followup({
        id: messageId,
        role: 'user',
        content: [{ type: 'text', text: task.text }],
        source: { kind: 'user', rpcId: 'pvq:' + task.id },
      })
      markSeen(messageId)
      if (state.strictMode) {
        agent.inject({
          id: 'pvqi-' + task.id,
          role: 'user',
          content: [{ type: 'text', text: '【排队任务完成约定】请完成本条任务消息中的请求。任务真正完成后，在你的最终回复末尾另起一行输出 __TASK_DONE__；若无法完成、需要用户补充信息或确认，则输出 __TASK_NEED_MORE__ 并简要说明。不要在其它位置输出这两个标志。' }],
          source: { kind: 'plugin', plugin: 'dsh-peak-valley-queue', form: 'instructions' },
        })
      }
      return true
    } catch (e) {
      inflight = null
      state.inflightTaskId = null
      const msg = String((e && e.message) || e)
      if (isReentrancyError(msg)) {
        // transient: the intercepted input's append is still publishing; the
        // task is fine, dispatch again shortly instead of failing it
        task.status = 'pending'
        task.error = null
        console.log('[pvq] followup reentrant -> retry task ' + task.id)
        deferDispatch(100)
        return false
      }
      failTask(task, msg, index)
      return false
    }
  }
  function maybeDispatch() {
    if (inflight || !sessionId) return
    if (!state.enabled || state.paused) return
    if (state.tasks.length === 0) return
    if (!periodInfo().canAuto) return
    const agent = agents ? agents.get(sessionId) : undefined
    if (!agent) return
    const task = state.tasks.find(t => t.status === 'pending')
    if (!task) return
    dispatchTask(task)
  }
  // The agent loop raises "session append cannot reenter while another append
  // is being published" when followup() runs inside the inbox-inserted publish
  // of the very input we just intercepted. That is a TRANSIENT race, not a
  // task failure: re-schedule the dispatch shortly and the append has settled.
  function isReentrancyError(msg) {
    return typeof msg === 'string' && (msg.indexOf('reenter') >= 0 || msg.indexOf('another append') >= 0)
  }
  let deferScheduled = false
  function deferDispatch(ms) {
    const delay = typeof ms === 'number' ? ms : 0
    if (deferScheduled) return
    deferScheduled = true
    const run = () => { deferScheduled = false; maybeDispatch() }
    const timerSvc = ctx.get('timer')
    if (timerSvc && typeof timerSvc.timeout === 'function') {
      try { timerSvc.timeout(run, delay); return } catch (e) { deferScheduled = false }
    }
    if (typeof setTimeout === 'function') {
      setTimeout(run, delay)
      return
    }
    run()
  }
  // Message-id dedupe against re-delivery. The approval/resume path (and any
  // loop replay) can re-insert a message into the inbox AFTER we already took
  // it into the queue; without this, the SAME task text gets queued twice and
  // re-runs after the first copy completes. A re-delivered id is consumed
  // (kept out of the agent loop) but never enqueued a second time.
  const seenMessageIds = new Map() // id -> ts (insertion order = age)
  function markSeen(id) {
    const now = Date.now()
    seenMessageIds.set(id, now)
    if (seenMessageIds.size > 500) {
      for (const k of seenMessageIds.keys()) {
        if (seenMessageIds.size <= 500) break
        seenMessageIds.delete(k) // delete oldest first (Map order)
      }
    }
  }
  function isSeen(id) {
    return seenMessageIds.has(id)
  }
  // ---------- settle / watchdog / status ----------
  // Completion is judged from REDUNDANT signals so one missed event can never
  // leave a task stuck in "执行中":
  //   1. agent/turn-stopping (Scoped<Agent>, same family as the interception
  //      that provably works in every runner) — the turn is closing,
  //   2. session/event turn/end — precise reason (completed/aborted/error/...),
  //   3. agent/status 'idle' — backstop: the loop flips the agent idle after
  //      the turn closes,
  //   4. the 10s watchdog — backstop for a turn that never started.
  // Signals 1–3 give turn/end a short window to land first so the precise
  // reason wins; then the settle proceeds.
  const diag = { statusEvents: 0, turnEndEvents: 0, turnStopping: 0, watchdogTicks: 0, assistantEvents: 0 }
  let lastFail = null
  let lastEventTurn = null
  let lastAgentStatus = null
  let settleTimer = null
  // A freshly dispatched task needs time for the loop to open its turn; idle
  // signals inside this window are stale leftovers from the PREVIOUS turn and
  // must NOT settle the new inflight task (that raced the queue into wrongly
  // deleting or interrupting the just-dispatched task).
  const IDLE_GRACE_MS = 15000
  const IDLE_SETTLE_MS = 1200
  function cancelSettleTimer() {
    if (settleTimer === null) return
    const t = settleTimer
    settleTimer = null
    try {
      if (typeof t === 'function') t()
      else if (typeof clearTimeout === 'function') clearTimeout(t)
    } catch (e) {}
  }
  function settleFromTimer(source) {
    settleTimer = null
    if (!inflight) return
    if (source === 'idle' && lastAgentStatus !== 'idle') return // a new turn started meanwhile
    // When the agent is idle the turn HAS ended: the task is done. Always
    // settle as COMPLETED (remove) — misclassifying this as blocked/failed
    // kept the task in the queue, paused, and made 继续任务 re-run the same
    // first task over and over.
    settleInflight(null, null, source)
  }
  function scheduleSettle(source) {
    cancelSettleTimer()
    const fn = () => settleFromTimer(source)
    const timerSvc = ctx.get('timer')
    if (timerSvc && typeof timerSvc.timeout === 'function') {
      try { settleTimer = timerSvc.timeout(fn, IDLE_SETTLE_MS) } catch (e) { settleTimer = null }
    }
    if (settleTimer === null && typeof setTimeout === 'function') {
      settleTimer = setTimeout(fn, IDLE_SETTLE_MS)
    }
  }
  function settleInflight(reasonKind, reasonObj, source) {
    if (!inflight) return
    cancelSettleTimer()
    const current = inflight
    inflight = null
    state.inflightTaskId = null
    const task = current.task
    // Fail only when the turn errored AND produced NO assistant reply — a
    // reply IS the completed output, and this runner delivers turn/end 'error'
    // for turns that answered fine (or errors after the answer), which must
    // not fail the task and re-pause the queue.
    if (reasonKind === 'error' && !current.sawReply) {
      const detail = reasonObj && reasonObj.error ? ((reasonObj.error.message) || String(reasonObj.error)) : '任务执行出错，队列已暂停'
      if (isReentrancyError(detail)) {
        // the turn itself hit the transient reentrancy wall (no reply was ever
        // produced); put the task back and dispatch again instead of failing
        current.task.status = 'pending'
        current.task.error = null
        console.log('[pvq] settle ' + current.task.id + ' RETRY (reentrancy) -> ' + detail)
        deferDispatch(100)
        return
      }
      failTask(task, detail, current.index)
      lastFail = {
        at: Date.now(),
        source: source || 'turn/end',
        reasonKind: reasonKind || null,
        sawReply: current.sawReply,
        turn: current.turn,
        eventTurn: lastEventTurn,
        error: detail,
      }
      console.log('[pvq] settle ' + task.id + ' FAIL (source=' + (source || 'turn/end') + ', sawReply=' + current.sawReply + ')')
      return
    }
    if (reasonKind === 'aborted' || reasonKind === 'max-tokens' || reasonKind === 'blocked' || (state.strictMode && !current.markerOk)) {
      let note
      if (state.strictMode && !current.markerOk) note = current.markerNeedMore ? '模型请求补充信息/确认（__TASK_NEED_MORE__）' : '未检测到完成标志（__TASK_DONE__）'
      else if (reasonKind === 'aborted') note = '任务被打断（已取消）'
      else if (reasonKind === 'max-tokens') note = '达到输出上限，任务未完成'
      else note = '任务未进入执行'
      interruptTask(task, current.index, note, reasonKind === 'blocked' ? 'task-blocked' : undefined)
      console.log('[pvq] settle ' + task.id + ' INTERRUPT (' + reasonKind + ', source=' + (source || 'turn/end') + ')')
      maybeDispatch()
      return
    }
    removeTask(current.taskId)
    maybeDispatch()
  }
  function watchdog() {
    if (!inflight) return
    const agent = agents ? agents.get(sessionId) : undefined
    if (!agent) {
      const cur = inflight
      inflight = null
      state.inflightTaskId = null
      failTask(cur.task, '会话代理已失效')
      return
    }
    // Freshness gate: the task may still be starting (claim/turn not yet open).
    const since = Date.now() - (inflight.dispatchedAt || 0)
    if (since < IDLE_GRACE_MS) return
    diag.watchdogTicks++
    // agent.status may not be a live readable property on the registry object;
    // lastAgentStatus (from agent/status events) is the reliable idle signal.
    if (agent.status === 'idle' || lastAgentStatus === 'idle') {
      // Same rule as the idle backstop: idle means done — remove, never block.
      settleInflight(null, null, 'watchdog')
    }
  }

  // ---------- events ----------
  // Interception at inbox insertion: catches BOTH normal sends (followup) and
  // interjections (steer) the moment they enter the agent inbox.
  ctx.on('agent/inbox/inserted', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent || !payload.message) return
    if (payload.agent.id !== sessionId) return
    const m = payload.message
    // Fallback reply signal: an assistant message entering the inbox while a
    // task is inflight means the agent produced output. session/event
    // assistant/message may carry a turn the claimed event never delivered,
    // so this independent event family is the belt-and-suspenders for
    // sawReply (an answered turn must NEVER be judged failed).
    if (m && m.role === 'assistant' && inflight) {
      inflight.sawReply = true
      return
    }
    if (!state.enabled) return
    const src = m && m.source
    const isUser = m.role === 'user' && src && src.kind === 'user'
    // Own dispatched message: rpcId prefix OR the exact id we injected. The
    // loop may normalize source, so the id match is the robust signal — if we
    // mis-detect ours, the dispatched message gets re-queued as a fresh copy
    // and the SAME task keeps re-dispatching (queue growth + repeated runs).
    const isOurs = isUser && (
      (typeof src.rpcId === 'string' && src.rpcId.indexOf('pvq') === 0) ||
      (!!inflight && m.id === inflight.messageId)
    )
    const textOnly = Array.isArray(m.content) && m.content.length > 0 && m.content.every(b => b && b.type === 'text' && typeof b.text === 'string')
    if (!isUser || isOurs || !textOnly) return
    if (isSeen(m.id)) {
      // Same message id already taken into the queue (approval/resume or loop
      // replay re-delivered it): consume it again so it never reaches the
      // agent loop, but DO NOT enqueue a second copy of the same task.
      try {
        payload.agent.inbox.remove(m.id)
      } catch (e) {}
      return
    }
    try {
      payload.agent.inbox.remove(m.id)
    } catch (e) {
      return
    }
    markSeen(m.id)
    // Always queue — paused or not. Silently dropping the user's message
    // (remove from inbox + discard) eats it with no trace: not in chat, not
    // in the queue, never sent. While paused the dispatch gate below keeps
    // it waiting until 继续任务.
    addTask(extractText(m))
    console.log('[pvq] intercepted input -> queue (' + m.id + ')' + (state.paused ? ' (paused: waiting)' : ''))
    // Dispatch immediately when in valley and idle — do NOT wait for the
    // 10s scheduler tick, or the delay reads as a stall. (No-op while paused.)
    maybeDispatch()
  })
  ctx.on('agent/inbox/claimed', (...args) => {
    const [payload] = evArgs(args)
    if (!inflight || !payload || !payload.message || !payload.agent) return
    if (payload.agent.id !== inflight.agentId) return
    // The loop may normalize the message id, so do NOT rely on the id match:
    // while a task is inflight it is the only claimable message (input is
    // intercepted), so any claim on this agent records its turn.
    if (inflight.turn === null) {
      inflight.turn = payload.turn
    }
  })
  ctx.on('agent/status', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent || typeof payload.status !== 'string') return
    if (payload.agent.id !== sessionId) return
    diag.statusEvents++
    lastAgentStatus = payload.status
    if (payload.status === 'running') {
      // a new turn started: drop any pending idle settle from the old turn
      cancelSettleTimer()
      return
    }
    if (payload.status === 'idle' && inflight) {
      const since = Date.now() - (inflight.dispatchedAt || 0)
      // turn/end should land right after the turn closes with the precise
      // reason; give it a short window, then settle from idle. An idle while
      // the task is still starting (unclaimed, inside the grace window) is a
      // stale leftover from the previous turn — ignore it.
      if (inflight.turn === null && since < IDLE_GRACE_MS) return
      scheduleSettle('idle')
    }
  })
  // The turn is about to close — a completion signal in the SAME event family
  // as the interception that provably works in every runner (Scoped<Agent>),
  // independent of session/event delivery. Observe only: serial event, do not
  // veto. turn/end may follow with the precise reason; settle after a window.
  ctx.on('agent/turn-stopping', (...args) => {
    const [payload] = evArgs(args)
    if (!inflight || !payload || !payload.agent) return
    if (payload.agent.id !== inflight.agentId) return
    diag.turnStopping++
    if (payload.turn === inflight.turn) {
      scheduleSettle('turn-stopping')
    }
  })
  ctx.on('session/event', (...args) => {
    const [session, event] = evArgs(args)
    if (!event || event.type === undefined || !event.data) return
    const evSessionId = session && session.id
    if (evSessionId !== sessionId) return
    if (!inflight) return
    if (event.type === 'turn/end') {
      diag.turnEndEvents++
      lastEventTurn = event.data.turn
      // claimed may never deliver its turn (different event family, not
      // guaranteed to reach dynamic hosts), so match loosely: exact turn OR
      // either side unknown. We are the only inflight on this agent, and the
      // agent is idle when we dispatch, so a turn/end in our window is ours.
      const turnMatch = inflight.turn === null || event.data.turn == null || event.data.turn === inflight.turn
      if (turnMatch) {
        const reason = event.data.reason
        settleInflight(reason && reason.kind, reason)
      }
    } else if (event.type === 'assistant/message') {
      diag.assistantEvents++
      // The agent produced output for our task. claimed may deliver a turn
      // that DIFFERS from the one on this event (or the event carries a turn
      // object), so NEVER gate sawReply on turn identity: we are the only
      // inflight on this session, the agent was idle at dispatch, and any
      // assistant message in our window is the reply. Output -> done; only
      // an error with NO output may fail the task.
      if (inflight.turn === null && typeof event.data.turn === 'number') inflight.turn = event.data.turn
      inflight.sawReply = true
      if (state.strictMode) {
        const text = extractText(event.data.message)
        if (text.indexOf('__TASK_DONE__') >= 0) inflight.markerOk = true
        if (text.indexOf('__TASK_NEED_MORE__') >= 0) inflight.markerNeedMore = true
      }
    }
  })
  ctx.on('agent/error', (...args) => {
    const [payload] = evArgs(args)
    if (!inflight || !payload || !payload.agent) return
    if (payload.agent.id !== inflight.agentId) return
    if (inflight.turn !== null && payload.turn !== inflight.turn) return
    inflight.errorSeen = true
    console.log('[pvq] agent/error during task ' + inflight.taskId)
  })

  // ---------- scheduler ----------
  ctx.interval(() => {
    maybeDispatch()
    watchdog()
  }, 10000)

  // ---------- rpc ----------
  io.handle('set-session', async (args) => {
    const id = args && typeof args.sessionId === 'string' ? args.sessionId : null
    if (!id) return { ok: true, adopted: ownerId }
    await loadOwner()
    if (!ownerId) {
      ownerId = id
      saveOwner()
    }
    if (id !== ownerId) {
      return { ok: true, adopted: ownerId }
    }
    sessionId = id
    await loadState()
    return { ok: true, adopted: ownerId }
  })
  io.handle('get-state', () => {
    const info = periodInfo()
    const agent = agents ? agents.get(sessionId) : undefined
    const wins = Array.isArray(state.peakWindows) ? state.peakWindows : []
    return {
      ownerSessionId: sessionId || ownerId,
      enabled: state.enabled,
      xMinutes: state.xMinutes,
      peakWindows: wins.map(w => ({ start: w.start, end: w.end })),
      peak1Start: wins[0] ? wins[0].start : '09:00',
      peak1End: wins[0] ? wins[0].end : '12:00',
      peak2Start: wins[1] ? wins[1].start : '14:00',
      peak2End: wins[1] ? wins[1].end : '18:00',
      peakDays: state.peakDays,
      useLocalTime: state.useLocalTime,
      utcOffsetHours: state.utcOffsetHours,
      strictMode: state.strictMode,
      notifyEnabled: state.notifyEnabled,
      notifyCommand: state.notifyCommand,
      notifyBrowser: state.notifyBrowser,
      paused: state.paused,
      pausedReason: state.pausedReason,
      inflightTaskId: state.inflightTaskId,
      inflightTask: inflight ? { id: inflight.taskId, text: inflight.task.text } : null,
      inflightSince: inflight ? inflight.dispatchedAt : null,
      agentFound: !!agent,
      agentStatus: agent ? agent.status : null,
      diag: { statusEvents: diag.statusEvents, turnEndEvents: diag.turnEndEvents, turnStopping: diag.turnStopping, watchdogTicks: diag.watchdogTicks, assistantEvents: diag.assistantEvents },
      lastFail: lastFail,
      tasks: state.tasks.map(t => ({ id: t.id, text: t.text, createdAt: t.createdAt, status: t.status, error: t.error || null })),
      period: {
        inValley: info.inValley,
        inPeak: info.inPeak,
        peakDay: info.peakDay,
        nextPeakAt: info.nextPeakMs,
        secondsToNextPeak: Math.round(info.secondsToNextPeak),
        secondsToNextValley: Math.round(info.secondsToNextValley),
        canAuto: info.canAuto,
      },
    }
  })
  io.handle('set-enabled', (args) => {
    const enabled = !!(args && args.enabled)
    if (state.enabled !== enabled) {
      state.enabled = enabled
      scheduleSave()
    }
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-x', (args) => {
    const v = Number(args && args.xMinutes)
    if (!Number.isFinite(v)) return { ok: false, reason: 'invalid' }
    state.xMinutes = Math.max(0, Math.min(1440, Math.round(v)))
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-peak', (args) => {
    // Legacy two-window form; maps onto the window list.
    const a = parseHM(args && args.start1)
    const b = parseHM(args && args.end1)
    const c = parseHM(args && args.start2)
    const d2 = parseHM(args && args.end2)
    if (a === null || b === null || c === null || d2 === null) return { ok: false, reason: 'invalid-time' }
    state.peakWindows = [{ start: padHM(a), end: padHM(b) }, { start: padHM(c), end: padHM(d2) }]
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-peak-windows', (args) => {
    const raw = Array.isArray(args && args.windows) ? args.windows : null
    if (raw === null) return { ok: false, reason: 'invalid' }
    const wins = normWindows(raw, null)
    if (wins === null) return { ok: false, reason: 'invalid-time' }
    state.peakWindows = wins
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-peak-days', (args) => {
    state.peakDays = args && args.daily ? 'daily' : 'weekdays'
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-timezone', (args) => {
    state.useLocalTime = !!(args && args.useLocalTime)
    const v = Number(args && args.utcOffsetHours)
    if (Number.isFinite(v)) state.utcOffsetHours = Math.max(-12, Math.min(14, Math.round(v)))
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('set-strict', (args) => {
    state.strictMode = !!(args && args.enabled)
    scheduleSave()
    return { ok: true }
  })
  io.handle('set-notify', (args) => {
    if (args && typeof args.enabled === 'boolean') state.notifyEnabled = args.enabled
    if (args && typeof args.command === 'string') state.notifyCommand = args.command
    if (args && typeof args.browser === 'boolean') state.notifyBrowser = args.browser
    scheduleSave()
    return { ok: true }
  })
  io.handle('add-task', (args) => {
    const text = typeof (args && args.text) === 'string' ? args.text.trim() : ''
    if (!text) return { ok: false, reason: 'empty' }
    if (!state.enabled) return { ok: false, reason: 'disabled' }
    // paused is NOT a rejection: like intercepted chat input, manual adds
    // queue and wait for 继续任务 (v10 rule: never silently drop input)
    const t = addTask(text)
    if (!t) return { ok: false, reason: 'empty' }
    maybeDispatch()
    return { ok: true, id: t.id }
  })
  // Dry-run a period-affecting change (peak windows / weekend / timezone):
  // returns whether the current time would flip from peak to valley and
  // whether tasks would start executing — used for the confirm-before-change
  // dialog. Never mutates real state.
  io.handle('preview-period', (args) => {
    const prevWasPeak = periodInfo().inPeak
    const prev = {
      peakWindows: state.peakWindows,
      peakDays: state.peakDays,
      useLocalTime: state.useLocalTime,
      utcOffsetHours: state.utcOffsetHours,
    }
    try {
      if (args && Array.isArray(args.windows)) {
        const wins = normWindows(args.windows, null)
        if (wins === null) return { ok: false, reason: 'invalid-time' }
        state.peakWindows = wins
      }
      if (args && typeof args.daily === 'boolean') state.peakDays = args.daily ? 'daily' : 'weekdays'
      if (args && typeof args.useLocalTime === 'boolean') state.useLocalTime = args.useLocalTime
      if (args && Number.isFinite(Number(args.utcOffsetHours))) {
        state.utcOffsetHours = Math.max(-12, Math.min(14, Math.round(Number(args.utcOffsetHours))))
      }
      const info = periodInfo()
      return {
        ok: true,
        wasPeak: prevWasPeak,
        nowValley: info.inValley,
        canAuto: info.canAuto,
        queued: state.tasks.length,
      }
    } finally {
      state.peakWindows = prev.peakWindows
      state.peakDays = prev.peakDays
      state.useLocalTime = prev.useLocalTime
      state.utcOffsetHours = prev.utcOffsetHours
    }
  })
  io.handle('merge-task', (args) => {
    const id = args && args.id
    const i = state.tasks.findIndex(t => t.id === id)
    if (i < 0) return { ok: false, reason: 'not-found' }
    if (state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    const next = state.tasks[i + 1]
    if (!next) return { ok: false, reason: 'no-next' }
    if (state.inflightTaskId === next.id) return { ok: false, reason: 'busy' }
    const t = state.tasks[i]
    t.text = t.text + '\n' + next.text
    if (t.status === 'failed' || t.status === 'interrupted') {
      t.status = 'pending'
      t.error = null
    }
    state.tasks.splice(i + 1, 1)
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('update-task', (args) => {
    const id = args && args.id
    const text = typeof (args && args.text) === 'string' ? args.text.trim() : ''
    if (!id || !text) return { ok: false, reason: 'invalid' }
    if (state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    const t = state.tasks.find(x => x.id === id)
    if (!t) return { ok: false, reason: 'not-found' }
    t.text = text
    if (t.status === 'failed' || t.status === 'interrupted') {
      t.status = 'pending'
      t.error = null
    }
    scheduleSave()
    maybeDispatch()
    return { ok: true }
  })
  io.handle('delete-task', (args) => {
    const id = args && args.id
    if (!id) return { ok: false }
    if (state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    removeTask(id)
    return { ok: true }
  })
  io.handle('reorder-tasks', (args) => {
    const ids = Array.isArray(args && args.ids) ? args.ids.filter(x => typeof x === 'string') : []
    if (ids.length === 0) return { ok: true }
    const byId = new Map(state.tasks.map(t => [t.id, t]))
    const next = []
    for (const id of ids) {
      const t = byId.get(id)
      if (t) {
        next.push(t)
        byId.delete(id)
      }
    }
    for (const t of byId.values()) next.push(t)
    state.tasks = next
    scheduleSave()
    return { ok: true }
  })
  io.handle('send-task', (args) => {
    const id = args && args.id
    const t = state.tasks.find(x => x.id === id)
    if (!t) return { ok: false, reason: 'not-found' }
    if (inflight) return { ok: false, reason: 'busy' }
    if (t.status === 'failed' || t.status === 'interrupted') {
      t.status = 'pending'
      t.error = null
    }
    return { ok: dispatchTask(t) }
  })
  io.handle('continue-queue', () => {
    if (state.paused) {
      state.paused = false
      state.pausedReason = null
      // Re-arm retryable tasks so "继续任务" actually resumes them in order.
      for (const t of state.tasks) {
        if (t.status === 'failed' || t.status === 'interrupted') {
          t.status = 'pending'
          t.error = null
        }
      }
      scheduleSave()
    }
    maybeDispatch()
    return { ok: true }
  })
  // Last-resort cleanup: settle the inflight task as completed and remove it.
  // Called by the client when a task has been stuck in "执行中" well past its
  // turn (agent idle) with every normal completion signal missed, or manually
  // by the user. The agent keeps running whatever it was doing — this only
  // fixes the QUEUE view so it never dead-locks on a ghost task.
  io.handle('force-settle', (args) => {
    if (!inflight) return { ok: true, settled: false }
    const id = args && args.id
    if (id && inflight.taskId !== id) return { ok: false, reason: 'not-inflight' }
    settleInflight(null, null, 'force')
    return { ok: true, settled: true }
  })
  } catch (e) {
    console.error('[pvq] host core apply failed:', e)
  }
}
