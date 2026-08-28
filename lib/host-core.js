/**
 * dsh-peak-valley-queue — SHARED HOST CORE (plain JS; no imports/exports).
 *
 * Per-session bucketed: every conversation that registers via set-session
 * gets its own queue (state, inflight task, completion signals, dedupe table,
 * timers, persistence file). Events are routed by the event's own session id,
 * so sessions in different workspaces each run an independent queue.
 *
 * createHostCore(ctx, io, opts):
 *   - ctx: Cordis context (agents / fs / shell / sandboxPolicy read lazily).
 *   - io:   { handle(method, handler) } — RPC registration (dynamic body wires
 *     harness.handle, static entry wires webServer routes).
 *   - opts: { storeBase } — DSH data dir for state files (static install);
 *     without it files fall back to <workspaceRoot>/.dsh/peak-valley-queue.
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

  // ---------- per-session buckets ----------
  const buckets = new Map() // sid -> bucket
  let lastSid = null // fallback session for RPC calls without sessionId
  function makeBucket(sid) {
    return {
      sid,
      state: defaults(),
      inflight: null,
      diag: { statusEvents: 0, turnEndEvents: 0, turnStopping: 0, watchdogTicks: 0, assistantEvents: 0, settleTrace: [] },
      lastFail: null,
      lastEventTurn: null,
      lastAgentStatus: null,
      settleTimer: null,
      seenMessageIds: new Map(), // id -> ts (insertion order = age)
      deferScheduled: false,
      loaded: false,
    }
  }
  // Settle-diagnostics ring buffer: records every completion-relevant event the
  // host observes (dispatch/claim/turn/end/status/watchdog/settle/load) with the
  // live inflight state at that moment. Exposed via get-state.diag.settleTrace
  // so a missed completion can be pinned to the exact missing signal.
  function diagTrace(b, kind, detail) {
    if (!b) return
    const t = b.diag.settleTrace
    if (!Array.isArray(t)) return
    t.push({
      at: Date.now(),
      kind,
      detail,
      inflight: b.inflight ? { taskId: b.inflight.taskId, turn: b.inflight.turn, msgId: b.inflight.messageId } : null,
      inflightTaskId: b.state ? b.state.inflightTaskId : null,
    })
    if (t.length > 80) t.splice(0, t.length - 80)
  }
  function bucketFor(sid) {
    if (!sid) return null
    let b = buckets.get(sid)
    if (!b) {
      b = makeBucket(sid)
      buckets.set(sid, b)
    }
    return b
  }
  function sidOf(args) {
    const s = args && typeof args.sessionId === 'string' ? args.sessionId : null
    if (s) lastSid = s
    return s || lastSid
  }
  function bucketOf(args) {
    const s = sidOf(args)
    return s ? buckets.get(s) : null
  }

  // ---------- state ----------
  function defaults() {
    return {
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
    }
  }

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
  // Clean an assistant Q&A entry for the decision trajectory: drop the
  // dsh-todo marker lines and checkbox/bullet/numbered prefixes, keep the
  // title line (the line right above the marker block) plus the list items —
  // the long preamble that echoes the task itself is dropped so the trajectory
  // reads as a compact list, not raw markup mixed with the original task.
  function cleanAssistantTodo(text) {
    if (typeof text !== 'string') return text
    const lines = text.split('\n')
    const out = []
    let inBlock = false
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim()
      if (/^<!--\s*dsh-todo:start\s*-->$/.test(t)) {
        // title: nearest non-blank line above the block (excluding markers)
        let j = i - 1
        while (j >= 0) {
          const up = lines[j].trim()
          if (up === '') { j--; continue }
          if (/^<!--\s*dsh-todo:(start|end)\s*-->$/.test(up)) break
          out.push(up.replace(/[：:]\s*$/, ''))
          break
        }
        inBlock = true
        continue
      }
      if (/^<!--\s*dsh-todo:end\s*-->$/.test(t)) { inBlock = false; continue }
      if (inBlock) {
        const clean = t.replace(/^[-*+]\s*\[[ xX]\]\s*/, '').replace(/^[-*+]\s+/, '').replace(/^\d+[.)]\s+/, '').trim()
        if (clean) out.push(clean)
      }
    }
    return out.join('\n')
  }
  // Clean a user's confirmation answer: strip the "关于"…"，我决定执行以下
  // 内容：" wrapper (and the title-less variant) that the dsh-todo panel
  // composes — the answer keeps only the chosen items.
  function cleanUserAnswer(text) {
    if (typeof text !== 'string') return text
    return String(text)
      .replace(/^关于[\s\S]*?，我决定执行以下内容[：:]\s*/, '')
      .replace(/^我决定执行以下内容[：:]\s*/, '')
      .trim()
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
  function stateFileSpec(sid) {
    const d = queueDirSpec()
    return { base: d.base, rel: d.dir + '/' + sid + '.json' }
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
  async function loadState(sid) {
    if (!sid) return
    const b = bucketFor(sid)
    try {
      // Flush any in-memory mutations that are still queued for persistence
      // (e.g. a completion settle's removal) BEFORE reading the file back —
      // otherwise the file may still hold a task the live bucket already
      // removed, and the reload would resurrect it.
      try { await writeChain } catch (e) {}
      let data = null
      if (fs()) {
        const spec = stateFileSpec(sid)
        const target = await fs().resolve(spec.rel, spec.base ? { cwd: spec.base } : undefined)
        const info = await fs().stat(target)
        if (info) data = JSON.parse(await fs().readText(target))
      }
      if (!data || typeof data !== 'object') return
      // Restart is a HARD boundary for mid-flight tasks: 'running' and
      // 'confirming' cannot legitimately survive a process restart — their
      // turn died with the old process, and letting them come back means the
      // queue silently re-runs them and (for 'confirming') hijacks the user's
      // next message as a stale confirmation answer. Downgrade them so they
      // only ever run again through an explicit 继续任务/编辑/送出.
      const seenTaskIds = new Set()
      const tasks = Array.isArray(data.tasks)
        ? data.tasks.filter(t => {
            // A corrupted state file can hold TWO tasks with the same id (a
            // pre-fix reinsert race). Keep the first copy only.
            if (t && typeof t.id === 'string') {
              if (seenTaskIds.has(t.id)) return false
              seenTaskIds.add(t.id)
            }
            return t && typeof t.id === 'string' && typeof t.text === 'string'
          }).map(t => {
            const raw = t.status
            const wasMidFlight = raw === 'running' || raw === 'confirming'
            return {
              id: t.id,
              text: t.text,
              createdAt: typeof t.createdAt === 'number' ? t.createdAt : Date.now(),
              status: wasMidFlight ? 'interrupted' : (raw === 'failed' ? 'failed' : (raw === 'interrupted' ? 'interrupted' : 'pending')),
              error: wasMidFlight ? '服务重启，任务未完成' : (typeof t.error === 'string' ? t.error : null),
              trace: Array.isArray(t.trace) ? t.trace.filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.text === 'string').map(x => ({ role: x.role, text: x.text })) : [],
            }
          })
        : []
      // A 'task-confirming' pause cannot survive a restart either: its task was
      // downgraded above, so it must NOT treat the next user input as the
      // answer to a confirmation from before the restart.
      const staleConfirm = data.pausedReason === 'task-confirming'
      b.state = {
        // Restart / fresh load always defaults the switch OFF: queued tasks
        // must never auto-dispatch until the user deliberately enables the
        // queue again (config keeps persisting; only the switch resets).
        enabled: false,
        xMinutes: numClamp(data.xMinutes, 30, 0, 1440),
        peakWindows: normWindows(data.peakWindows, data) || defaults().peakWindows,
        peakDays: data.peakDays === 'daily' ? 'daily' : 'weekdays',
        useLocalTime: data.useLocalTime !== false,
        utcOffsetHours: numClamp(data.utcOffsetHours, 8, -12, 14),
        strictMode: data.strictMode === true,
        notifyEnabled: data.notifyEnabled === true,
        notifyCommand: typeof data.notifyCommand === 'string' ? data.notifyCommand : '',
        notifyBrowser: data.notifyBrowser !== false,
        paused: data.paused === true && !staleConfirm,
        pausedReason: data.paused === true && !staleConfirm && typeof data.pausedReason === 'string' ? data.pausedReason : null,
        tasks,
        inflightTaskId: null,
      }
      b.loaded = true
      diagTrace(b, 'load', { enabled: b.state.enabled, taskCount: b.state.tasks.length, downgraded: tasks.some(t => t.status === 'interrupted' && t.error === '服务重启，任务未完成') })
      // Persist the downgrade so a stale 'confirming'/'running' file entry
      // cannot re-hijack the next restart either.
      if (data.inflightTaskId || tasks.some(t => t.status === 'interrupted' && t.error === '服务重启，任务未完成')) scheduleSave(b)
    } catch (e) {
      console.error('[pvq] load failed (' + sid + '):', e)
    }
  }
  function scheduleSave(b) {
    if (!b || !b.sid) return
    writeChain = writeChain.then(async () => {
      try {
        if (!fs()) return
        const spec = stateFileSpec(b.sid)
        const target = await fs().resolve(spec.rel, spec.base ? { cwd: spec.base } : undefined)
        await fs().writeText(target, JSON.stringify(buildDoc(b), null, 2), undefined, undefined, policyArg())
      } catch (e) {
        console.error('[pvq] persist failed (' + b.sid + '):', e)
      }
    })
  }
  function buildDoc(b) {
    const st = b.state
    return {
      version: 5,
      enabled: st.enabled,
      xMinutes: st.xMinutes,
      peakWindows: st.peakWindows.map(w => ({ start: w.start, end: w.end })),
      peakDays: st.peakDays,
      useLocalTime: st.useLocalTime,
      utcOffsetHours: st.utcOffsetHours,
      strictMode: st.strictMode,
      notifyEnabled: st.notifyEnabled,
      notifyCommand: st.notifyCommand,
      notifyBrowser: st.notifyBrowser,
      paused: st.paused,
      pausedReason: st.pausedReason,
      tasks: st.tasks.map(t => ({ id: t.id, text: t.text, createdAt: t.createdAt, status: t.status, error: t.error || null, trace: Array.isArray(t.trace) ? t.trace.map(x => ({ role: x.role, text: x.text })) : [] })),
      inflightTaskId: st.inflightTaskId || null,
    }
  }

  // ---------- time / peak-valley ----------
  // Official rule (api-docs.deepseek.com): peak = Beijing Mon-Fri 09:00-12:00
  // and 14:00-18:00; every other minute (weekends, lunch, nights) is off-peak.
  function isPeakDay(state, dow) {
    return state.peakDays === 'daily' || (dow >= 1 && dow <= 5)
  }
  function periodInfo(b) {
    const state = b.state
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
      return { inValley: true, inPeak: false, peakDay: isPeakDay(state, dow), nextPeakMs: nowMs, secondsToNextPeak: 0, secondsToNextValley: 0, canAuto: true }
    }
    const inWindow = (min, s, e) => (s <= e ? min >= s && min < e : min >= s || min < e)
    const peakDay = isPeakDay(state, dow)
    const inPeak = peakDay && wins.some(w => inWindow(clockMin, w.s, w.e))
    let nextPeakMin = null
    for (let k = 0; k < 8; k++) {
      const dayDow = (dow + k) % 7
      if (!isPeakDay(state, dayDow)) continue
      const base = (clockDay + k) * 1440
      for (const w of wins) {
        const b0 = base + w.s
        if (b0 > nowAbs && (nextPeakMin === null || b0 < nextPeakMin)) nextPeakMin = b0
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

  // ---------- queue ops (per bucket) ----------
  function nextTaskId() {
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  }
  function addTask(b, text) {
    const t = String(text || '').trim()
    if (!t) return null
    const task = { id: nextTaskId(), text: t, createdAt: Date.now(), status: 'pending', error: null, trace: [] }
    b.state.tasks.push(task)
    scheduleSave(b)
    return task
  }
  function removeTask(b, id) {
    const i = b.state.tasks.findIndex(t => t.id === id)
    if (i >= 0) {
      b.state.tasks.splice(i, 1)
      scheduleSave(b)
    }
  }
  function reinsertTask(b, task, index) {
    // Match by id (not object identity): a reload can replace task objects,
    // which used to make this insert a SECOND copy of the same task id.
    const exists = b.state.tasks.some(t => t === task || t.id === task.id)
    if (!exists) {
      const at = typeof index === 'number' ? Math.max(0, Math.min(index, b.state.tasks.length)) : b.state.tasks.length
      b.state.tasks.splice(at, 0, task)
    }
  }
  function setPaused(b, reason) {
    if (!b.state.paused) {
      b.state.paused = true
      b.state.pausedReason = reason
      runNotify(b)
    }
  }
  function failTask(b, task, error, index) {
    task.status = 'failed'
    task.error = error
    reinsertTask(b, task, index)
    setPaused(b, 'task-failed')
    scheduleSave(b)
    b.lastFail = {
      at: Date.now(),
      source: 'fail',
      reasonKind: 'error',
      sawReply: false,
      turn: b.inflight ? b.inflight.turn : null,
      eventTurn: b.lastEventTurn,
      error,
    }
    console.log('[pvq] task failed (' + b.sid + '): ' + task.id + ' -> ' + error)
  }
  function interruptTask(b, task, index, note, pauseReason) {
    task.status = 'interrupted'
    task.error = note
    reinsertTask(b, task, index)
    setPaused(b, pauseReason || 'task-interrupted')
    scheduleSave(b)
    console.log('[pvq] task interrupted (' + b.sid + '): ' + task.id + ' -> ' + note)
  }
  // Optional shell command on pause (power-user escape hatch; may hit the
  // sandbox/approval flow — fire-and-forget, log-only, never blocks the queue).
  function runNotify(b) {
    if (!b.state.notifyEnabled) return
    if (!b.state.notifyCommand || !shell()) return
    try {
      const spec = shell().resolve({ command: b.state.notifyCommand, timeoutMs: 15000 })
      shell().run(spec).then(() => {}).catch((e) => {
        console.error('[pvq] notify run failed:', e)
      })
    } catch (e) {
      console.error('[pvq] notify failed:', e)
    }
  }

  // ---------- dispatch / settle / watchdog ----------
  function dispatchTask(b, task) {
    if (b.inflight) return false
    const agent = agents ? agents.get(b.sid) : undefined
    if (!agent) {
      failTask(b, task, '会话代理不可用')
      return false
    }
    task.status = 'running'
    task.error = null
    const index = b.state.tasks.indexOf(task)
    const messageId = 'pvq-' + task.id
    b.inflight = {
      taskId: task.id,
      messageId,
      agentId: agent.id,
      turn: null,
      errorSeen: false,
      sawReply: false,
      sawTodo: false,
      todoText: null,
      markerOk: !b.state.strictMode,
      markerNeedMore: false,
      task,
      index,
      dispatchedAt: Date.now(),
    }
    b.state.inflightTaskId = task.id
    scheduleSave(b)
    diagTrace(b, 'dispatch', { task: task.id, msgId: messageId, agent: agent.id })
    try {
      agent.followup({
        id: messageId,
        role: 'user',
        content: [{ type: 'text', text: task.text }],
        source: { kind: 'user', rpcId: 'pvq:' + task.id },
      })
      markSeen(b, messageId)
      if (b.state.strictMode) {
        agent.inject({
          id: 'pvqi-' + task.id,
          role: 'user',
          content: [{ type: 'text', text: '【排队任务完成约定】请完成本条任务消息中的请求。任务真正完成后，在你的最终回复末尾另起一行输出 __TASK_DONE__；若无法完成、需要用户补充信息或确认，则输出 __TASK_NEED_MORE__ 并简要说明。不要在其它位置输出这两个标志。' }],
          source: { kind: 'plugin', plugin: 'dsh-peak-valley-queue', form: 'instructions' },
        })
      }
      return true
    } catch (e) {
      b.inflight = null
      b.state.inflightTaskId = null
      const msg = String((e && e.message) || e)
      if (isReentrancyError(msg)) {
        // transient: the intercepted input's append is still publishing; the
        // task is fine, dispatch again shortly instead of failing it
        task.status = 'pending'
        task.error = null
        console.log('[pvq] followup reentrant -> retry task ' + task.id)
        deferDispatch(b, 100)
        return false
      }
      failTask(b, task, msg, index)
      return false
    }
  }
  function maybeDispatch(b) {
    if (!b) return
    if (b.inflight || !b.sid) return
    if (!b.state.enabled || b.state.paused) return
    if (b.state.tasks.length === 0) return
    if (!periodInfo(b).canAuto) return
    const agent = agents ? agents.get(b.sid) : undefined
    if (!agent) return
    const task = b.state.tasks.find(t => t.status === 'pending')
    if (!task) return
    dispatchTask(b, task)
  }
  // The agent loop raises "session append cannot reenter while another append
  // is being published" when followup() runs inside the inbox-inserted publish
  // of the very input we just intercepted. That is a TRANSIENT race, not a
  // task failure: re-schedule the dispatch shortly and the append has settled.
  function isReentrancyError(msg) {
    return typeof msg === 'string' && (msg.indexOf('reenter') >= 0 || msg.indexOf('another append') >= 0)
  }
  // dsh-todo-enhancer contract: a reply wrapped in the decision markers means
  // the agent is asking the USER to confirm choices — the task is NOT complete.
  function hasTodoMarker(text) {
    return typeof text === 'string' && text.indexOf('<!-- dsh-todo:start -->') >= 0
  }
  function deferDispatch(b, ms) {
    if (!b) return
    const delay = typeof ms === 'number' ? ms : 0
    if (b.deferScheduled) return
    b.deferScheduled = true
    const run = () => { b.deferScheduled = false; maybeDispatch(b) }
    const timerSvc = ctx.get('timer')
    if (timerSvc && typeof timerSvc.timeout === 'function') {
      try { timerSvc.timeout(run, delay); return } catch (e) { b.deferScheduled = false }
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
  function markSeen(b, id) {
    const now = Date.now()
    b.seenMessageIds.set(id, now)
    if (b.seenMessageIds.size > 500) {
      for (const k of b.seenMessageIds.keys()) {
        if (b.seenMessageIds.size <= 500) break
        b.seenMessageIds.delete(k) // delete oldest first (Map order)
      }
    }
  }
  function isSeen(b, id) {
    return b.seenMessageIds.has(id)
  }
  // ---------- stale inbox sweep (restart replay protection) ----------
  // The DSH agent Inbox REHYDRATES pending messages from persisted
  // agent/inbox/spliced events when a session resumes after a restart (it
  // replays the durable splices without firing agent/inbox/inserted). A task
  // message we dispatched via agent.followup (rpcId "pvq:...") that was still
  // pending at shutdown therefore comes back to life AFTER the restart — the
  // agent loop processes it and the task text AUTO-SENDS, even though the
  // queue switch is OFF. Sweep any pending pvq- message that is NOT the
  // current inflight dispatch: the queue re-dispatches queued tasks with a
  // fresh followup when the user enables it, so a replayed leftover must never
  // reach the agent loop.
  // A message is one of our dispatched task messages when EITHER its rpcId
  // carries the "pvq:" prefix OR its message id carries the "pvq-" prefix.
  // The loop may normalize source.rpcId away on replay, so the id prefix is
  // the robust signal — a stale replayed dispatch must never be treated as a
  // fresh user input (it would be re-queued and re-run).
  function isPvqDispatched(m) {
    if (!m) return false
    const rpc = m.source && m.source.rpcId
    return (typeof rpc === 'string' && rpc.indexOf('pvq') === 0) ||
      (typeof m.id === 'string' && m.id.indexOf('pvq-') === 0)
  }
  function sweepAgentInbox(agent, keepId) {
    if (!agent || !agent.inbox) return
    const lists = [agent.inbox.nextTurn, agent.inbox.nextStep].filter(l => Array.isArray(l))
    if (lists.length === 0) return
    for (const list of lists) {
      for (const m of list) {
        if (!m || m.role !== 'user') continue
        if (!isPvqDispatched(m)) continue
        if (keepId && m.id === keepId) continue
        try {
          if (typeof agent.inbox.remove === 'function') agent.inbox.remove(m.id)
        } catch (e) {}
      }
    }
  }
  function sweepStaleInbox(b) {
    if (!b || !b.sid) return
    const agent = agents ? agents.get(b.sid) : undefined
    if (!agent) return
    sweepAgentInbox(agent, b.inflight ? b.inflight.messageId : null)
  }
  // Global backstop: sweep EVERY known agent's inbox, including sessions that
  // have not registered a bucket yet (the client's set-session may lag behind
  // the resumed agent loop after a restart).
  function sweepAllAgents() {
    if (!agents || typeof agents.list !== 'function') return
    try {
      for (const agent of agents.list()) {
        if (!agent) continue
        const b = buckets.get(agent.id)
        sweepAgentInbox(agent, b && b.inflight ? b.inflight.messageId : null)
      }
    } catch (e) {}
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
  // A freshly dispatched task needs time for the loop to open its turn; idle
  // signals inside this window are stale leftovers from the PREVIOUS turn and
  // must NOT settle the new inflight task (that raced the queue into wrongly
  // deleting or interrupting the just-dispatched task).
  const IDLE_GRACE_MS = 15000
  const IDLE_SETTLE_MS = 1200
  function cancelSettleTimer(b) {
    if (b.settleTimer === null) return
    const t = b.settleTimer
    b.settleTimer = null
    try {
      if (typeof t === 'function') t()
      else if (typeof clearTimeout === 'function') clearTimeout(t)
    } catch (e) {}
  }
  function settleFromTimer(b, source) {
    b.settleTimer = null
    if (!b.inflight) return
    if (source === 'idle' && b.lastAgentStatus !== 'idle') return // a new turn started meanwhile
    // When the agent is idle the turn HAS ended: the task is done. Always
    // settle as COMPLETED (remove) — misclassifying this as blocked/failed
    // kept the task in the queue, paused, and made 继续任务 re-run the same
    // first task over and over.
    settleInflight(b, null, null, source)
  }
  function scheduleSettle(b, source) {
    cancelSettleTimer(b)
    const fn = () => settleFromTimer(b, source)
    const timerSvc = ctx.get('timer')
    if (timerSvc && typeof timerSvc.timeout === 'function') {
      try { b.settleTimer = timerSvc.timeout(fn, IDLE_SETTLE_MS) } catch (e) { b.settleTimer = null }
    }
    if (b.settleTimer === null && typeof setTimeout === 'function') {
      b.settleTimer = setTimeout(fn, IDLE_SETTLE_MS)
    }
  }
  function settleInflight(b, reasonKind, reasonObj, source) {
    if (!b.inflight) return
    cancelSettleTimer(b)
    const current = b.inflight
    b.inflight = null
    b.state.inflightTaskId = null
    const task = current.task
    diagTrace(b, 'settle', { source: source || 'turn/end', reasonKind: reasonKind || null, task: task.id, sawReply: current.sawReply, sawTodo: current.sawTodo })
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
        deferDispatch(b, 100)
        return
      }
      failTask(b, task, detail, current.index)
      b.lastFail = {
        at: Date.now(),
        source: source || 'turn/end',
        reasonKind: reasonKind || null,
        sawReply: current.sawReply,
        turn: current.turn,
        eventTurn: b.lastEventTurn,
        error: detail,
      }
      console.log('[pvq] settle ' + task.id + ' FAIL (source=' + (source || 'turn/end') + ', sawReply=' + current.sawReply + ')')
      return
    }
    // dsh-todo integration: the agent asked the user to confirm decisions
    // (<!-- dsh-todo:start --> marker) but did not pause. The task is NOT
    // complete — hold it as 待确认 and pause the queue until the user
    // responds (编辑 / 送出 / 删除 / 继续任务不会自动重跑它).
    if (current.sawTodo) {
      current.task.status = 'confirming'
      current.task.error = '等待用户确认（决策清单）'
      reinsertTask(b, current.task, current.index)
      // record the agent's question in the execution trace (Q&A round),
      // cleaned: markers/checkbox prefixes stripped, task-echo preamble dropped
      if (!Array.isArray(current.task.trace)) current.task.trace = []
      if (current.todoText) current.task.trace.push({ role: 'assistant', text: cleanAssistantTodo(current.todoText) })
      setPaused(b, 'task-confirming')
      console.log('[pvq] settle ' + current.task.id + ' HOLD (confirming)')
      return
    }
    if (reasonKind === 'aborted' || reasonKind === 'max-tokens' || reasonKind === 'blocked' || (b.state.strictMode && !current.markerOk)) {
      let note
      if (b.state.strictMode && !current.markerOk) note = current.markerNeedMore ? '模型请求补充信息/确认（__TASK_NEED_MORE__）' : '未检测到完成标志（__TASK_DONE__）'
      else if (reasonKind === 'aborted') note = '任务被打断（已取消）'
      else if (reasonKind === 'max-tokens') note = '达到输出上限，任务未完成'
      else note = '任务未进入执行'
      interruptTask(b, task, current.index, note, reasonKind === 'blocked' ? 'task-blocked' : undefined)
      console.log('[pvq] settle ' + task.id + ' INTERRUPT (' + reasonKind + ', source=' + (source || 'turn/end') + ')')
      maybeDispatch(b)
      return
    }
    removeTask(b, current.taskId)
    maybeDispatch(b)
  }
  function watchdog(b) {
    if (!b.inflight) return
    const agent = agents ? agents.get(b.sid) : undefined
    if (!agent) {
      const cur = b.inflight
      b.inflight = null
      b.state.inflightTaskId = null
      failTask(b, cur.task, '会话代理已失效')
      return
    }
    // Freshness gate: the task may still be starting (claim/turn not yet open).
    const since = Date.now() - (b.inflight.dispatchedAt || 0)
    if (since < IDLE_GRACE_MS) return
    b.diag.watchdogTicks++
    // agent.status may not be a live readable property on the registry object;
    // lastAgentStatus (from agent/status events) is the reliable idle signal.
    diagTrace(b, 'watchdog', { since, agentStatus: agent.status, lastAgentStatus: b.lastAgentStatus })
    if (agent.status === 'idle' || b.lastAgentStatus === 'idle') {
      // Same rule as the idle backstop: idle means done — remove, never block.
      settleInflight(b, null, null, 'watchdog')
    }
  }

  // ---------- events (routed by the event's own session id) ----------
  // Interception at inbox insertion: catches BOTH normal sends (followup) and
  // interjections (steer) the moment they enter the agent inbox.
  ctx.on('agent/inbox/inserted', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent || !payload.message) return
    const b = buckets.get(payload.agent.id)
    if (!b) return
    const m = payload.message
    // Fallback reply signal: an assistant message entering the inbox while a
    // task is inflight means the agent produced output. session/event
    // assistant/message may carry a turn the claimed event never delivered,
    // so this independent event family is the belt-and-suspenders for
    // sawReply (an answered turn must NEVER be judged failed).
    if (m && m.role === 'assistant' && b.inflight) {
      b.inflight.sawReply = true
      if (hasTodoMarker(extractText(m))) {
        b.inflight.sawTodo = true
        b.inflight.todoText = extractText(m)
      }
      return
    }
    const src = m && m.source
    const isUser = m.role === 'user' && src && src.kind === 'user'
    // Own dispatched-task messages: pass the CURRENT inflight dispatch through
    // to the agent loop, but REMOVE any stale one — a "pvq:"-rpcId message
    // whose task is not inflight (restart / approval / loop replay). A stale
    // replay would otherwise be processed by the loop and AUTO-SEND the task
    // text after a restart even with the switch OFF. This runs BEFORE the
    // enabled gate so replays are dropped while disabled too.
    const oursInflight = isUser && !!b.inflight && m.id === b.inflight.messageId
    const oursStale = isUser && !oursInflight && isPvqDispatched(m)
    if (oursInflight) return
    if (oursStale) {
      try {
        payload.agent.inbox.remove(m.id)
      } catch (e) {}
      return
    }
    if (!b.state.enabled) return
    const textOnly = Array.isArray(m.content) && m.content.length > 0 && m.content.every(x => x && x.type === 'text' && typeof x.text === 'string')
    if (!isUser || !textOnly) return
    if (isSeen(b, m.id)) {
      // Same message id already taken into the queue (approval/resume or loop
      // replay re-delivered it): consume it again so it never reaches the
      // agent loop, but DO NOT enqueue a second copy of the same task.
      try {
        payload.agent.inbox.remove(m.id)
      } catch (e) {}
      return
    }
    // dsh-todo confirmation: while the queue is paused awaiting a user
    // confirmation (task-confirming), the next input IS that confirmation.
    // Merge it into the held task (NOT a new task) AND keep the user's own
    // message in the inbox so it shows in the chat and the agent answers it
    // directly — no followup copy, no second dispatch. Must run BEFORE the
    // generic inbox.remove below.
    const confirmTask = b.state.tasks.find(t => t.status === 'confirming')
    if (confirmTask && b.state.paused && b.state.pausedReason === 'task-confirming') {
      // The Q&A round is recorded in the task trace (LLM 问 / 用户 答), NOT
      // mixed into the original task text. The panel-composed "关于…，我决定
      // 执行以下内容：" wrapper is stripped so only the chosen items remain.
      if (!Array.isArray(confirmTask.trace)) confirmTask.trace = []
      confirmTask.trace.push({ role: 'user', text: cleanUserAnswer(extractText(m)) })
      confirmTask.status = 'running'
      confirmTask.error = null
      b.state.paused = false
      b.state.pausedReason = null
      markSeen(b, m.id)
      b.inflight = {
        taskId: confirmTask.id,
        messageId: m.id,
        agentId: payload.agent.id,
        turn: null,
        errorSeen: false,
        sawReply: false,
        sawTodo: false,
        markerOk: !b.state.strictMode,
        markerNeedMore: false,
        task: confirmTask,
        index: b.state.tasks.indexOf(confirmTask),
        dispatchedAt: Date.now(),
      }
      b.state.inflightTaskId = confirmTask.id
      scheduleSave(b)
      console.log('[pvq] confirmation merged into ' + confirmTask.id + ' (kept in chat, not a new task)')
      return
    }
    // Remove the message from the agent inbox and check the result: the real
    // Inbox.remove returns FALSE (no throw) when the message is already gone —
    // which is exactly what happens when a SECOND host instance (static +
    // dynamic double-mount) already took it. Skipping on a false return keeps
    // every input queued exactly once no matter how many instances intercept.
    try {
      if (payload.agent.inbox.remove(m.id) === false) return
    } catch (e) {
      return
    }
    markSeen(b, m.id)
    // Always queue — paused or not. Silently dropping the user's message
    // (remove from inbox + discard) eats it with no trace: not in chat, not
    // in the queue, never sent. While paused the dispatch gate below keeps
    // it waiting until 继续任务.
    addTask(b, extractText(m))
    console.log('[pvq] intercepted input -> queue (' + m.id + ')' + (b.state.paused ? ' (paused: waiting)' : ''))
    // Dispatch immediately when in valley and idle — do NOT wait for the
    // 10s scheduler tick, or the delay reads as a stall. (No-op while paused.)
    maybeDispatch(b)
  })
  ctx.on('agent/inbox/claimed', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.message || !payload.agent) return
    const b = buckets.get(payload.agent.id)
    if (!b || !b.inflight) return
    if (payload.agent.id !== b.inflight.agentId) return
    // The loop may normalize the message id, so do NOT rely on the id match:
    // while a task is inflight it is the only claimable message (input is
    // intercepted), so any claim on this agent records its turn.
    if (b.inflight.turn === null) {
      b.inflight.turn = payload.turn
      diagTrace(b, 'claimed', { turn: payload.turn, msgId: payload.message && payload.message.id })
    }
  })
  ctx.on('agent/status', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent || typeof payload.status !== 'string') return
    const b = buckets.get(payload.agent.id)
    if (!b) return
    b.diag.statusEvents++
    b.lastAgentStatus = payload.status
    diagTrace(b, 'status', { status: payload.status, since: b.inflight ? Date.now() - (b.inflight.dispatchedAt || 0) : null })
    if (payload.status === 'running') {
      // a new turn started: drop any pending idle settle from the old turn
      cancelSettleTimer(b)
      return
    }
    if (payload.status === 'idle' && b.inflight) {
      const since = Date.now() - (b.inflight.dispatchedAt || 0)
      // turn/end should land right after the turn closes with the precise
      // reason; give it a short window, then settle from idle. An idle while
      // the task is still starting (unclaimed, inside the grace window) is a
      // stale leftover from the previous turn — ignore it.
      if (b.inflight.turn === null && since < IDLE_GRACE_MS) return
      scheduleSettle(b, 'idle')
    }
  })
  // The turn is about to close — a completion signal in the SAME event family
  // as the interception that provably works in every runner (Scoped<Agent>),
  // independent of session/event delivery. Observe only: serial event, do not
  // veto. turn/end may follow with the precise reason; settle after a window.
  ctx.on('agent/turn-stopping', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent) return
    const b = buckets.get(payload.agent.id)
    if (!b || !b.inflight) return
    if (payload.agent.id !== b.inflight.agentId) return
    b.diag.turnStopping++
    diagTrace(b, 'turn-stopping', { turn: payload.turn, inflightTurn: b.inflight.turn })
    if (payload.turn === b.inflight.turn) {
      scheduleSettle(b, 'turn-stopping')
    }
  })
  ctx.on('session/event', (...args) => {
    const [session, event] = evArgs(args)
    if (!event || event.type === undefined || !event.data) return
    const evSessionId = session && session.id
    const b = evSessionId ? buckets.get(evSessionId) : null
    if (!b || !b.inflight) return
    if (event.type === 'turn/end') {
      b.diag.turnEndEvents++
      b.lastEventTurn = event.data.turn
      // claimed may never deliver its turn (different event family, not
      // guaranteed to reach dynamic hosts), so match loosely: exact turn OR
      // either side unknown. We are the only inflight on this agent, and the
      // agent is idle when we dispatch, so a turn/end in our window is ours.
      const turnMatch = b.inflight.turn === null || event.data.turn == null || event.data.turn === b.inflight.turn
      const reason = event.data.reason
      diagTrace(b, 'turn/end', { turn: event.data.turn, reason: reason && reason.kind, inflightTurn: b.inflight.turn, turnMatch })
      if (turnMatch) {
        settleInflight(b, reason && reason.kind, reason)
      }
    } else if (event.type === 'assistant/message') {
      b.diag.assistantEvents++
      // The agent produced output for our task. claimed may deliver a turn
      // that DIFFERS from the one on this event (or the event carries a turn
      // object), so NEVER gate sawReply on turn identity: we are the only
      // inflight on this session, the agent was idle at dispatch, and any
      // assistant message in our window is the reply. Output -> done; only
      // an error with NO output may fail the task.
      if (b.inflight.turn === null && typeof event.data.turn === 'number') b.inflight.turn = event.data.turn
      b.inflight.sawReply = true
      if (hasTodoMarker(extractText(event.data.message))) {
        b.inflight.sawTodo = true
        b.inflight.todoText = extractText(event.data.message)
      }
      diagTrace(b, 'assistant', { turn: event.data.turn, sawTodo: b.inflight.sawTodo })
      if (b.state.strictMode) {
        const text = extractText(event.data.message)
        if (text.indexOf('__TASK_DONE__') >= 0) b.inflight.markerOk = true
        if (text.indexOf('__TASK_NEED_MORE__') >= 0) b.inflight.markerNeedMore = true
      }
    }
  })
  ctx.on('agent/error', (...args) => {
    const [payload] = evArgs(args)
    if (!payload || !payload.agent) return
    const b = buckets.get(payload.agent.id)
    if (!b || !b.inflight) return
    if (payload.agent.id !== b.inflight.agentId) return
    if (b.inflight.turn !== null && payload.turn !== b.inflight.turn) return
    b.inflight.errorSeen = true
    console.log('[pvq] agent/error during task ' + b.inflight.taskId)
  })

  // ---------- scheduler (every bucket) ----------
  ctx.interval(() => {
    // Restart replay protection backstop: any pvq- leftover that reappeared
    // in an inbox (rehydrated after a process restart) is removed here too,
    // in case the loop wakes before the client's set-session registration.
    sweepAllAgents()
    for (const b of buckets.values()) {
      sweepStaleInbox(b)
      maybeDispatch(b)
      watchdog(b)
    }
  }, 10000)

  // ---------- rpc ----------
  let writeChain = Promise.resolve()
  io.handle('set-session', async (args) => {
    const id = args && typeof args.sessionId === 'string' ? args.sessionId : null
    if (!id) return { ok: true, adopted: null }
    lastSid = id
    const existed = buckets.has(id)
    const b = bucketFor(id)
    // A LIVE bucket must never be reset from disk mid-flight: the client
    // re-registers on every page refresh, and reloading would (a) resurrect a
    // task whose completion settle hasn't been flushed to the file yet and
    // (b) mislabel a genuinely running task as "服务重启，任务未完成". Only a
    // fresh bucket (new host boot / new session) or an idle one loads.
    if (!existed || !b.inflight) await loadState(id)
    diagTrace(b, 'set-session', { existed, loaded: !existed || !b.inflight })
    // After a restart the agent inbox may already hold rehydrated pvq-
    // leftovers from the previous process — sweep them so the loop never
    // auto-sends a task the user did not re-enable.
    sweepStaleInbox(b)
    return { ok: true, adopted: b ? b.sid : id }
  })
  // Test/dev helper: re-read the session's state file into the live bucket so
  // tasks injected into the persistence file (scripts/inject-state.mjs) take
  // effect immediately — no restart, no page reload.
  io.handle('reload-state', async (args) => {
    const sid = sidOf(args)
    if (!sid) return { ok: false, reason: 'no-session' }
    const b = bucketFor(sid)
    // reload-state re-reads the session file (injected tasks/config) but must
    // NOT flip the switch — loadState's enabled:false is a RESTART default,
    // not a live-reload default.
    const wasEnabled = b.state.enabled
    cancelSettleTimer(b)
    b.inflight = null
    b.state.inflightTaskId = null
    await loadState(sid)
    b.state.enabled = wasEnabled
    sweepStaleInbox(b)
    maybeDispatch(b)
    return { ok: true, adopted: sid }
  })
  io.handle('get-state', (args) => {
    const b = bucketOf(args)
    if (!b) return null
    const info = periodInfo(b)
    const agent = agents ? agents.get(b.sid) : undefined
    const wins = Array.isArray(b.state.peakWindows) ? b.state.peakWindows : []
    return {
      sessionId: b.sid,
      enabled: b.state.enabled,
      xMinutes: b.state.xMinutes,
      peakWindows: wins.map(w => ({ start: w.start, end: w.end })),
      peak1Start: wins[0] ? wins[0].start : '09:00',
      peak1End: wins[0] ? wins[0].end : '12:00',
      peak2Start: wins[1] ? wins[1].start : '14:00',
      peak2End: wins[1] ? wins[1].end : '18:00',
      peakDays: b.state.peakDays,
      useLocalTime: b.state.useLocalTime,
      utcOffsetHours: b.state.utcOffsetHours,
      strictMode: b.state.strictMode,
      notifyEnabled: b.state.notifyEnabled,
      notifyCommand: b.state.notifyCommand,
      notifyBrowser: b.state.notifyBrowser,
      paused: b.state.paused,
      pausedReason: b.state.pausedReason,
      inflightTaskId: b.state.inflightTaskId,
      inflightTask: b.inflight ? { id: b.inflight.taskId, text: b.inflight.task.text } : null,
      inflightSince: b.inflight ? b.inflight.dispatchedAt : null,
      agentFound: !!agent,
      agentStatus: agent ? agent.status : null,
      diag: { statusEvents: b.diag.statusEvents, turnEndEvents: b.diag.turnEndEvents, turnStopping: b.diag.turnStopping, watchdogTicks: b.diag.watchdogTicks, assistantEvents: b.diag.assistantEvents, settleTrace: b.diag.settleTrace },
      lastFail: b.lastFail,
      tasks: b.state.tasks.map(t => ({ id: t.id, text: t.text, createdAt: t.createdAt, status: t.status, error: t.error || null, trace: Array.isArray(t.trace) ? t.trace.map(x => ({ role: x.role, text: x.text })) : [] })),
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
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const enabled = !!(args && args.enabled)
    if (b.state.enabled !== enabled) {
      b.state.enabled = enabled
      scheduleSave(b)
    }
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-x', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const v = Number(args && args.xMinutes)
    if (!Number.isFinite(v)) return { ok: false, reason: 'invalid' }
    b.state.xMinutes = Math.max(0, Math.min(1440, Math.round(v)))
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-peak', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    // Legacy two-window form; maps onto the window list.
    const a = parseHM(args && args.start1)
    const c = parseHM(args && args.end1)
    const e = parseHM(args && args.start2)
    const f = parseHM(args && args.end2)
    if (a === null || c === null || e === null || f === null) return { ok: false, reason: 'invalid-time' }
    b.state.peakWindows = [{ start: padHM(a), end: padHM(c) }, { start: padHM(e), end: padHM(f) }]
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-peak-windows', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const raw = Array.isArray(args && args.windows) ? args.windows : null
    if (raw === null) return { ok: false, reason: 'invalid' }
    const wins = normWindows(raw, null)
    if (wins === null) return { ok: false, reason: 'invalid-time' }
    b.state.peakWindows = wins
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-peak-days', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    b.state.peakDays = args && args.daily ? 'daily' : 'weekdays'
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-timezone', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    b.state.useLocalTime = !!(args && args.useLocalTime)
    const v = Number(args && args.utcOffsetHours)
    if (Number.isFinite(v)) b.state.utcOffsetHours = Math.max(-12, Math.min(14, Math.round(v)))
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('set-strict', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    b.state.strictMode = !!(args && args.enabled)
    scheduleSave(b)
    return { ok: true }
  })
  io.handle('set-notify', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    if (args && typeof args.enabled === 'boolean') b.state.notifyEnabled = args.enabled
    if (args && typeof args.command === 'string') b.state.notifyCommand = args.command
    if (args && typeof args.browser === 'boolean') b.state.notifyBrowser = args.browser
    scheduleSave(b)
    return { ok: true }
  })
  io.handle('add-task', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const text = typeof (args && args.text) === 'string' ? args.text.trim() : ''
    if (!text) return { ok: false, reason: 'empty' }
    if (!b.state.enabled) return { ok: false, reason: 'disabled' }
    // paused is NOT a rejection: like intercepted chat input, manual adds
    // queue and wait for 继续任务 (v10 rule: never silently drop input)
    const t = addTask(b, text)
    if (!t) return { ok: false, reason: 'empty' }
    maybeDispatch(b)
    return { ok: true, id: t.id }
  })
  // Dry-run a period-affecting change (peak windows / weekend / timezone):
  // returns whether the current time would flip from peak to valley and
  // whether tasks would start executing — used for the confirm-before-change
  // dialog. Never mutates real state.
  io.handle('preview-period', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const prevWasPeak = periodInfo(b).inPeak
    const prev = {
      peakWindows: b.state.peakWindows,
      peakDays: b.state.peakDays,
      useLocalTime: b.state.useLocalTime,
      utcOffsetHours: b.state.utcOffsetHours,
    }
    try {
      if (args && Array.isArray(args.windows)) {
        const wins = normWindows(args.windows, null)
        if (wins === null) return { ok: false, reason: 'invalid-time' }
        b.state.peakWindows = wins
      }
      if (args && typeof args.daily === 'boolean') b.state.peakDays = args.daily ? 'daily' : 'weekdays'
      if (args && typeof args.useLocalTime === 'boolean') b.state.useLocalTime = args.useLocalTime
      if (args && Number.isFinite(Number(args.utcOffsetHours))) {
        b.state.utcOffsetHours = Math.max(-12, Math.min(14, Math.round(Number(args.utcOffsetHours))))
      }
      const info = periodInfo(b)
      return {
        ok: true,
        wasPeak: prevWasPeak,
        nowValley: info.inValley,
        canAuto: info.canAuto,
        queued: b.state.tasks.length,
      }
    } finally {
      b.state.peakWindows = prev.peakWindows
      b.state.peakDays = prev.peakDays
      b.state.useLocalTime = prev.useLocalTime
      b.state.utcOffsetHours = prev.utcOffsetHours
    }
  })
  io.handle('merge-task', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const id = args && args.id
    const i = b.state.tasks.findIndex(t => t.id === id)
    if (i < 0) return { ok: false, reason: 'not-found' }
    if (b.state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    const next = b.state.tasks[i + 1]
    if (!next) return { ok: false, reason: 'no-next' }
    if (b.state.inflightTaskId === next.id) return { ok: false, reason: 'busy' }
    const t = b.state.tasks[i]
    t.text = t.text + '\n' + next.text
    if (t.status === 'failed' || t.status === 'interrupted' || t.status === 'confirming') {
      t.status = 'pending'
      t.error = null
    }
    b.state.tasks.splice(i + 1, 1)
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('update-task', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const id = args && args.id
    const text = typeof (args && args.text) === 'string' ? args.text.trim() : ''
    if (!id || !text) return { ok: false, reason: 'invalid' }
    if (b.state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    const t = b.state.tasks.find(x => x.id === id)
    if (!t) return { ok: false, reason: 'not-found' }
    t.text = text
    if (t.status === 'failed' || t.status === 'interrupted' || t.status === 'confirming') {
      t.status = 'pending'
      t.error = null
    }
    scheduleSave(b)
    maybeDispatch(b)
    return { ok: true }
  })
  io.handle('delete-task', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const id = args && args.id
    if (!id) return { ok: false }
    if (b.state.inflightTaskId === id) return { ok: false, reason: 'busy' }
    removeTask(b, id)
    return { ok: true }
  })
  io.handle('reorder-tasks', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const ids = Array.isArray(args && args.ids) ? args.ids.filter(x => typeof x === 'string') : []
    if (ids.length === 0) return { ok: true }
    const byId = new Map(b.state.tasks.map(t => [t.id, t]))
    const next = []
    for (const id of ids) {
      const t = byId.get(id)
      if (t) {
        next.push(t)
        byId.delete(id)
      }
    }
    for (const t of byId.values()) next.push(t)
    b.state.tasks = next
    scheduleSave(b)
    return { ok: true }
  })
  io.handle('send-task', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    const id = args && args.id
    const t = b.state.tasks.find(x => x.id === id)
    if (!t) return { ok: false, reason: 'not-found' }
    if (b.inflight) return { ok: false, reason: 'busy' }
    if (t.status === 'failed' || t.status === 'interrupted' || t.status === 'confirming') {
      t.status = 'pending'
      t.error = null
    }
    return { ok: dispatchTask(b, t) }
  })
  io.handle('continue-queue', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: false, reason: 'no-session' }
    if (b.state.paused) {
      b.state.paused = false
      b.state.pausedReason = null
      // Re-arm retryable tasks so "继续任务" actually resumes them in order.
      for (const t of b.state.tasks) {
        if (t.status === 'failed' || t.status === 'interrupted') {
          t.status = 'pending'
          t.error = null
        }
      }
      scheduleSave(b)
    }
    maybeDispatch(b)
    return { ok: true }
  })
  // Last-resort cleanup: settle the inflight task as completed and remove it.
  // Called by the client when a task has been stuck in "执行中" well past its
  // turn (agent idle) with every normal completion signal missed, or manually
  // by the user. The agent keeps running whatever it was doing — this only
  // fixes the QUEUE view so it never dead-locks on a ghost task.
  io.handle('force-settle', (args) => {
    const b = bucketOf(args)
    if (!b) return { ok: true, settled: false }
    if (!b.inflight) return { ok: true, settled: false }
    const id = args && args.id
    if (id && b.inflight.taskId !== id) return { ok: false, reason: 'not-inflight' }
    settleInflight(b, null, null, 'force')
    return { ok: true, settled: true }
  })
  } catch (e) {
    console.error('[pvq] host core apply failed:', e)
  }
}
