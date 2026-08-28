/* dsh-peak-valley-queue — CLIENT bundle (web platform, module-loader form).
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
    /**
     * dsh-peak-valley-queue — SHARED CLIENT CORE (plain JS; references `React` as
     * a free variable and receives the RPC adapter through `call(method, args)`).
     *
     * UI:
     *   - composer switch (conversation.input.left),
     *   - the queue panel: status row + config section + task list with
     *     edit / delete / drag-sort / manual add/send / continue,
     *   - better-sidebar tab "峰谷排队" when ctx.betterSidebar is available
     *     (falls back to the right details column otherwise).
     *
     * CSS is injected through a plain <style> tag (works in both the static bundle
     * and the dynamic runner, no styles builtin needed).
     */
    
    function createClientCore(ctx, hostCall) {
      // Safety net: an apply-time throw must NEVER fail the loader entry (a static
      // entry that throws at apply takes the whole plugin-set down). Any failure
      // degrades to a log line instead.
      try {
      // Every RPC is scoped to a session: the host routes by sessionId, so inject
      // the current registered session unless the caller set one explicitly.
      const call = (method, args) => {
        const a = args || {}
        if (a.sessionId !== undefined) return hostCall(method, a)
        return hostCall(method, { ...a, sessionId: registeredSession || undefined })
      }
      const slots = ctx.get('slots')
      if (slots === undefined) return
      const layout = ctx.get('layout')
    
      // ---------- styles ----------
      const CSS = `.pvq-toggle{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border:1px solid var(--dsw-alias-border-l1,#bbb);border-radius:999px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#222);cursor:pointer;font-size:12px;line-height:1.5;white-space:nowrap}
    .pvq-toggle:hover{border-color:var(--dsw-alias-border-l2,#999)}
    .pvq-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-label-secondary,#888);flex:none}
    .pvq-dot.on{background:var(--dsw-alias-state-success-primary,#2ecc71)}
    .pvq-toggle.on .pvq-dot{background:var(--dsw-alias-state-success-primary,#2ecc71)}
    .pvq-toggle-label{font-weight:600}
    .pvq-badge{background:var(--dsw-alias-brand-primary,#5b8cff);color:#fff;border-radius:999px;font-size:10px;min-width:16px;text-align:center;padding:0 4px;flex:none}
    .pvq-util{background:transparent;border:1px solid var(--dsw-alias-border-l1,#bbb);color:var(--dsw-alias-label-primary,#222);border-radius:6px;padding:2px 8px;font-size:12px;cursor:pointer}
    .pvq-util:hover{border-color:var(--dsw-alias-border-l2,#999)}
    .pvq-panel{display:flex;flex-direction:column;gap:10px;padding:12px 10px;height:100%;overflow-y:auto;font-size:12px;color:var(--dsw-alias-label-primary,#222)}
    .pvq-panel-header{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .pvq-panel-title{font-size:14px;font-weight:700;display:inline-flex;align-items:center;gap:6px}
    .pvq-panel-title .pvq-dot{width:10px;height:10px}
    .pvq-status{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1,#bbb);border-radius:8px;background:var(--dsw-alias-bg-layer-2,#f6f6f6)}
    .pvq-status .pvq-tag{font-weight:600}
    .pvq-status .pvq-tag.peak{color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-status .pvq-tag.valley{color:var(--dsw-alias-state-success-primary,#2ecc71)}
    .pvq-status .pvq-tag.paused{color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-status .pvq-meta{color:var(--dsw-alias-label-secondary,#888);flex:1 1 100%}
    .pvq-section-title{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px;cursor:pointer;user-select:none;font-weight:600;border-bottom:1px solid var(--dsw-alias-border-l1,#bbb)}
    .pvq-section-title .pvq-caret{color:var(--dsw-alias-label-secondary,#888)}
    .pvq-config{display:flex;flex-direction:column;gap:8px;padding:4px 2px}
    .pvq-field{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;min-height:24px}
    .pvq-field .pvq-name{flex:1;min-width:0;text-align:left;line-height:1.4}
    .pvq-field .pvq-value{flex:none;display:inline-flex;align-items:center;gap:4px}
    .pvq-config input[type=number],.pvq-config input[type=time],.pvq-config textarea{border:1px solid var(--dsw-alias-border-l1,#bbb);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#222);padding:3px 6px;font:inherit}
    .pvq-config input[type=time]{width:auto}
    .pvq-config input[type=number]{width:72px;text-align:right}
    .pvq-config textarea{width:100%;min-height:52px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;margin-top:2px}
    .pvq-hint{color:var(--dsw-alias-label-secondary,#888);font-size:11px;line-height:1.5}
    .pvq-banner{display:flex;align-items:center;gap:8px;padding:5px 8px;border:1px solid var(--dsw-alias-state-error-primary,#e5484d);border-radius:8px;color:var(--dsw-alias-state-error-primary,#e5484d);background:var(--dsw-alias-bg-layer-2,#f6f6f6)}
    .pvq-banner-text{flex:1}
    .pvq-continue{padding:2px 12px;border-radius:6px;border:1px solid var(--dsw-alias-state-error-primary,#e5484d);background:transparent;color:var(--dsw-alias-state-error-primary,#e5484d);cursor:pointer;font-size:12px;flex:none}
    .pvq-continue:hover{background:var(--dsw-alias-state-error-primary,#e5484d);color:#fff}
    .pvq-list{display:flex;flex-direction:column;gap:4px;flex:1 1 auto;min-height:0;overflow-y:auto}
    .pvq-row{display:flex;flex-direction:column;gap:4px;padding:5px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,#f6f6f6);border:1px solid transparent}
    .pvq-row:hover{border-color:var(--dsw-alias-border-l1,#bbb)}
    .pvq-row.failed{border-color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-row.interrupted{border-color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-row.confirming{border-color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-row.running{border-color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-row.dragging{opacity:.5;pointer-events:none}
    .pvq-row-top{display:flex;align-items:center;gap:6px}
    .pvq-grip{cursor:grab;color:var(--dsw-alias-label-secondary,#888);flex:none;touch-action:none}
    .pvq-grip:active{cursor:grabbing}
    .pvq-idx{color:var(--dsw-alias-label-secondary,#888);min-width:16px;text-align:right;flex:none}
    .pvq-text{flex:1;min-width:0;word-break:break-word;white-space:pre-wrap;cursor:text;line-height:1.5;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
    .pvq-text.expanded{display:block;-webkit-line-clamp:unset;overflow:visible}
    .pvq-expand{align-self:flex-start;border:none;background:transparent;color:var(--dsw-alias-brand-primary,#5b8cff);cursor:pointer;padding:0;font-size:11px}
    .pvq-expand:hover{text-decoration:underline}
    .pvq-actions{display:flex;align-items:center;gap:6px;justify-content:flex-end;flex-wrap:wrap}
    .pvq-merge{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#888);cursor:pointer;padding:0 3px;font-size:13px;flex:none;line-height:1}
    .pvq-merge:hover{color:var(--dsw-alias-brand-primary,#5b8cff)}
    .pvq-err{color:var(--dsw-alias-state-error-primary,#e5484d);flex:none}
    .pvq-warn{color:var(--dsw-alias-state-warn-primary,#f0a020);flex:none}
    .pvq-running{color:var(--dsw-alias-state-warn-primary,#f0a020);flex:none}
    .pvq-send{padding:1px 10px;border-radius:6px;border:1px solid var(--dsw-alias-brand-primary,#5b8cff);background:transparent;color:var(--dsw-alias-brand-primary,#5b8cff);cursor:pointer;flex:none;font-size:12px}
    .pvq-send:hover{background:var(--dsw-alias-brand-primary,#5b8cff);color:#fff}
    .pvq-del{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#888);cursor:pointer;flex:none;padding:0 3px;font-size:12px}
    .pvq-del:hover{color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-edit{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2,#999);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#222);font:inherit;padding:4px 6px;resize:vertical}
    .pvq-btn{padding:1px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,#999);background:transparent;color:var(--dsw-alias-label-primary,#222);cursor:pointer;flex:none;font-size:12px}
    .pvq-empty{color:var(--dsw-alias-label-secondary,#888);padding:6px 2px}
    .pvq-window-row{display:flex;align-items:center;gap:6px}
    .pvq-window-row input[type=time]{width:auto;flex:none}
    .pvq-window-row .pvq-win-del{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#888);cursor:pointer;flex:none;padding:0 4px;font-size:14px;line-height:1}
    .pvq-window-row .pvq-win-del:hover{color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-add{align-self:flex-start;border:1px dashed var(--dsw-alias-border-l2,#999);background:transparent;color:var(--dsw-alias-label-secondary,#888);border-radius:6px;padding:2px 10px;font-size:12px;cursor:pointer}
    .pvq-add:hover{border-color:var(--dsw-alias-brand-primary,#5b8cff);color:var(--dsw-alias-brand-primary,#5b8cff)}
    .pvq-sub{display:flex;flex-direction:column;gap:3px}
    .pvq-sub-name{font-size:11px;color:var(--dsw-alias-label-secondary,#888);line-height:1.4}
    .pvq-float{position:fixed;top:12px;right:12px;bottom:12px;width:320px;max-width:calc(100vw - 24px);z-index:9999;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,#bbb);border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.18);overflow:hidden;pointer-events:auto}
    .pvq-float-head{display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,#bbb)}
    .pvq-float-body{flex:1;overflow:hidden}
    .pvq-addrow{display:flex;align-items:center;gap:6px}
    .pvq-addinput{flex:1;min-width:0;border:1px solid var(--dsw-alias-border-l1,#bbb);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#222);padding:3px 6px;font:inherit;font-size:12px}
    .pvq-addinput:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#5b8cff)}
    .pvq-diag{color:var(--dsw-alias-label-secondary,#888);font-size:10px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;line-height:1.4}
    .pvq-force{padding:1px 8px;border-radius:6px;border:1px solid var(--dsw-alias-state-warn-primary,#f0a020);background:transparent;color:var(--dsw-alias-state-warn-primary,#f0a020);cursor:pointer;flex:none;font-size:12px}
    .pvq-force:hover{background:var(--dsw-alias-state-warn-primary,#f0a020);color:#fff}
    .pvq-notice{padding:4px 8px;border:1px solid var(--dsw-alias-state-warn-primary,#f0a020);border-radius:6px;color:var(--dsw-alias-state-warn-primary,#f0a020);font-size:11px;line-height:1.4}
    .pvq-trace{display:flex;flex-direction:column;gap:2px;margin-top:2px}
    .pvq-trace-list{display:flex;flex-direction:column;gap:3px;border-left:2px solid var(--dsw-alias-border-l1,#bbb);padding-left:6px;margin-top:2px}
    .pvq-trace-item{display:flex;gap:5px;font-size:11px;line-height:1.4;align-items:flex-start}
    .pvq-trace-role{flex:none;font-weight:700;color:var(--dsw-alias-label-secondary,#888)}
    .pvq-trace-item.a .pvq-trace-role{color:var(--dsw-alias-state-success-primary,#2ecc71)}
    .pvq-trace-item.q .pvq-trace-role{color:var(--dsw-alias-brand-primary,#5b8cff)}
    .pvq-trace-text{flex:1;min-width:0;word-break:break-word;white-space:pre-wrap;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
    .pvq-trace-text.long{cursor:pointer}
    .pvq-trace-text.expanded{display:block;-webkit-line-clamp:unset;overflow:visible}
    .pvq-trace-text.measured{display:block;-webkit-line-clamp:unset;overflow:visible;height:auto}`
      function ensureCss() {
        if (typeof document === 'undefined') return
        const selector = 'style[data-plugin-css="dsh-peak-valley-queue"]'
        if (document.querySelector(selector) !== null) return
        const tag = document.createElement('style')
        tag.setAttribute('data-plugin-css', 'dsh-peak-valley-queue')
        tag.textContent = CSS
        document.head.appendChild(tag)
      }
      ensureCss()
    
      // ---------- pause notification (client side) ----------
      // Browser system notification on every pause (one-time permission grant),
      // repeated every 30 min while still paused. Never blocks anything.
      const PAUSE_REASONS = {
        'task-failed': '任务执行失败',
        'task-interrupted': '任务被打断',
        'task-blocked': '任务阻塞超时',
        'task-confirming': '等待用户确认',
      }
      function fireNotify(s) {
        if (!s || !s.notifyEnabled) return
        const text = PAUSE_REASONS[s.pausedReason] || s.pausedReason || '未知原因'
        const title = '队列已暂停：' + text
        const body = '队列 ' + (Array.isArray(s.tasks) ? s.tasks.length : 0) + ' 项任务在等待。到侧栏「峰谷排队」点「继续任务」恢复。'
        if (s.notifyBrowser !== false && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try { new Notification(title, { body, tag: 'pvq-pause' }) } catch (e) {}
        }
      }
      let prevPaused = false
      let lastPauseNotifyAt = 0
      function notifyCheck() {
        const s = stateFor(registeredSession)
        if (!s) return
        if (!s.paused) { prevPaused = false; return }
        const first = !prevPaused
        const repeatDue = Date.now() - lastPauseNotifyAt >= 30 * 60 * 1000
        if (first || repeatDue) {
          lastPauseNotifyAt = Date.now()
          fireNotify(s)
        }
        prevPaused = true
      }
      // Last-resort cleanup: the client poll provably works (the UI updates), so
      // it is the most reliable completion backstop of all. If a task stays
      // "执行中" while the agent is idle (its turn must have ended) for over a
      // minute, every normal completion signal was missed — force-settle it so the
      // queue can never dead-lock on a ghost task. At most one force per 30s.
      let lastForceAt = 0
      function stuckCheck() {
        const s = stateFor(registeredSession)
        if (!s || !s.inflightTaskId || !s.inflightSince) return
        // One rule, and it is duration-independent: when the agent is idle the
        // turn HAS ended, so our inflight task is done — remove it. NO arbitrary
        // timeout that could cut off a legitimately long task: the agent staying
        // "running" is the honest signal that work is still in progress.
        if (s.agentStatus === 'idle' && Date.now() - s.inflightSince > 10 * 1000) {
          if (Date.now() - lastForceAt < 30 * 1000) return
          lastForceAt = Date.now()
          console.log('[pvq] client force-settle stuck inflight ' + s.inflightTaskId)
          call('force-settle', { id: s.inflightTaskId }).then((r) => {
            if (r && r.settled) showForceNotice('已自动清理：代理已空闲但完成信号未到')
            refresh(registeredSession)
          }).catch(() => {})
        }
      }
      function showForceNotice(text) {
        setUi({ forceNotice: text })
        const timerSvc = ctx.get('timer')
        const clear = () => setUi({ forceNotice: null })
        if (timerSvc && typeof timerSvc.timeout === 'function') {
          try { timerSvc.timeout(clear, 8000) } catch (e) { clear() }
        } else if (typeof setTimeout === 'function') {
          setTimeout(clear, 8000)
        } else {
          clear()
        }
      }
    
      // ---------- per-session store ----------
      const states = new Map() // sessionId -> latest state snapshot
      const knownSessions = new Set()
      const subs = new Set()
      const notify = () => { for (const fn of subs) fn() }
      const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn) }
      function stateFor(sid) {
        return sid ? states.get(sid) : null
      }
      async function refresh(sid) {
        try {
          const target = sid || registeredSession
          const s = await call('get-state', target ? { sessionId: target } : {})
          if (s && typeof s === 'object') {
            states.set(s.sessionId || target || 'default', s)
            notify()
          }
        } catch (e) { /* host not ready yet */ }
      }
      let registeredSession = null
      function ensureSession(sessionId) {
        if (!sessionId) return Promise.resolve()
        registeredSession = sessionId
        knownSessions.add(sessionId)
        return call('set-session', { sessionId }).then(() => refresh(sessionId)).catch(() => {})
      }
      const openPanel = () => {
        if (panel && panel.kind === 'tab') {
          try { panel.sb.openTab({ type: 'pvq-queue', title: '峰谷排队' }) } catch (e) {}
        } else {
          setUi({ floatVisible: true })
        }
      }
      const closePanel = () => {
        if (panel && panel.kind === 'tab') {
          try { panel.sb.closeTab('pvq-queue') } catch (e) {}
        } else {
          setUi({ floatVisible: false })
        }
      }
      const setEnabled = (enabled, sid) => {
        const target = sid || registeredSession
        const run = () => call('set-enabled', { enabled, sessionId: target || undefined }).then(() => {
          refresh(target)
          if (enabled) {
            // Probe the panel host BEFORE opening so the tab/float exists on the
            // very first click — previously the 1s probe interval could lag behind
            // the click and the panel only appeared on a SECOND click.
            updatePanelMode()
            openPanel()
          } else {
            closePanel()
          }
        }).catch(() => {})
        // First click can race session registration (set-session not yet done on a
        // fresh mount) — register first, then toggle. ensureSession never rejects
        // (it swallows host-not-ready), so the toggle ALWAYS runs after it: one
        // click always works instead of silently dropping the first attempt.
        Promise.resolve(target ? ensureSession(target) : undefined).then(run)
      }
    
      // Safe slot registration: a throwing register/inject must NEVER fail the
      // plugin's apply() — a static loader entry that throws at apply time takes
      // the whole plugin-set down with it ("failed to apply loader entry").
      // Returns the injection disposer; the inject callback MUST return the
      // register() disposer, otherwise disposing the injection only cancels the
      // wait and the dock fallback survives migration as a ghost panel.
      function safeSlot(name, opts, render) {
        if (!slots) return null
        try {
          return slots.inject(name, () => slots.register(opts, render))
        } catch (e) {
          console.error('[pvq] slot ' + name + ' inject failed:', e)
          return null
        }
      }
    
      // ---------- panel root: capability-based host discovery + self-built fallback ----------
      // The queue panel needs a root panel. We NEVER depend on any specific plugin:
      //   - a host is accepted purely by CAPABILITY SHAPE (the tab-host control
      //     surface: registerTab/openTab/closeTab), never by what its name means;
      //   - SIDEBAR_HOST_KEYS is an EXTENSION REGISTRY of known sidebar-service
      //     lookup keys. Cordis exposes NO service enumeration (verified against
      //     its source: ctx/registry/reflect all read by name), so a key is needed
      //     to reach a service at all — the shape check, not the name, qualifies a
      //     host, and supporting a future sidebar plugin is a one-line registry
      //     entry (or nothing, if it declares a mountable panel slot);
      //   - when NO host exists (betterSidebar not installed etc.), we build a
      //     minimal floating sidebar ourselves on shell.overlay — a LIST-kind slot
      //     at root scope, the correct control type and depth for a frame surface.
      // Hosts are re-probed every second so load order never matters. Default
      // state: queue OFF -> no panel is opened at all.
      const SIDEBAR_HOST_KEYS = ['betterSidebar']
      function hasTabHostShape(svc) {
        return !!svc && typeof svc.registerTab === 'function' && typeof svc.openTab === 'function' && typeof svc.closeTab === 'function'
      }
      function findSidebar() {
        for (const key of SIDEBAR_HOST_KEYS) {
          const svc = ctx.get(key)
          if (hasTabHostShape(svc)) return svc
        }
        return null
      }
      const ui = { floatVisible: true }
      const setUi = (patch) => { Object.assign(ui, patch); notify() }
      function useUi() {
        const [u, setU] = React.useState({ ...ui })
        React.useEffect(() => subscribe(() => setU({ ...ui })), [])
        return u
      }
      let panel = null // { kind: 'tab', sb, dispose } | { kind: 'float', dispose }
    
      function teardownPanel() {
        if (panel) {
          try { if (panel.dispose) panel.dispose() } catch (e) {}
          panel = null
        }
      }
      function setupTabMode(sb) {
        let tabDisposer = null
        try {
          tabDisposer = sb.registerTab({
            id: 'pvq-queue',
            title: '峰谷排队',
            // Explicit control type: a single-instance tab, deduped by id, so
            // repeated openTab focuses the existing tab in any host.
            single: true,
            dedupeKey: () => 'pvq-queue',
            component: (tabProps) => React.createElement(QueueTab, tabProps),
          })
        } catch (e) {
          console.error('[pvq] registerTab failed:', e)
        }
        panel = {
          kind: 'tab',
          sb,
          dispose: () => {
            try { sb.closeTab('pvq-queue') } catch (e) {}
            try { if (tabDisposer) tabDisposer() } catch (e) {}
          },
        }
        // Default off: the tab only appears once the queue is enabled.
        const st = stateFor(registeredSession)
        if (st && st.enabled) {
          try { sb.openTab({ type: 'pvq-queue', title: '峰谷排队' }) } catch (e) {}
        }
      }
      function setupFloatMode() {
        const d = safeSlot('shell.overlay', { name: 'shell.overlay', id: 'pvq-float', order: 20 }, () => React.createElement(FloatingSidebar, null))
        panel = { kind: 'float', dispose: () => { if (d) { try { d() } catch (e) {} } } }
      }
      function updatePanelMode() {
        const sb = findSidebar()
        const curTab = !!(panel && panel.kind === 'tab')
        if (panel && !!sb === curTab) return
        teardownPanel()
        if (sb) setupTabMode(sb)
        else setupFloatMode()
      }
    
      // ---------- react helpers ----------
      function useSessionState(sid) {
        const [s, setS] = React.useState(sid ? states.get(sid) : null)
        React.useEffect(() => subscribe(() => setS(sid ? states.get(sid) : null)), [sid])
        return s
      }
      function fmtDur(secs) {
        if (!Number.isFinite(secs) || secs < 0) return '--'
        const d = Math.floor(secs / 86400)
        const h = Math.floor((secs % 86400) / 3600)
        const m = Math.floor((secs % 3600) / 60)
        const s = Math.floor(secs % 60)
        if (d > 0) return d + '天' + h + '时'
        if (h > 0) return h + '时' + m + '分'
        if (m > 0) return m + '分' + s + '秒'
        return s + '秒'
      }
    
      // ---------- switch (composer tool row) ----------
      function SwitchButton(props) {
        const s = useSessionState(props.sessionId)
        React.useEffect(() => { ensureSession(props.sessionId) }, [props.sessionId])
        const enabled = !!(s && s.enabled)
        const count = s && s.tasks ? s.tasks.length : 0
        return React.createElement('button', {
          className: 'pvq-toggle' + (enabled ? ' on' : ''),
          title: '峰谷任务排队：' + (enabled ? '已开启（新消息进入队列，谷段自动发送）' : '已关闭（消息直接发送）') + (count > 0 ? '｜队列 ' + count + ' 项，侧栏页签查看' : '｜侧栏页签查看队列与配置'),
          onClick: () => setEnabled(!enabled, props.sessionId),
        },
          React.createElement('span', { className: 'pvq-dot' }),
          React.createElement('span', { className: 'pvq-toggle-label' }, '峰谷排队'),
          count > 0 ? React.createElement('span', { className: 'pvq-badge' }, String(count)) : null,
        )
      }
    
      // ---------- task row (vertical: meta / text / expand / actions) ----------
      const TEXT_CLAMP = 84 // ~3 lines at 12px in a 320px panel; CSS line-clamp is the visual safety net
      function TaskRow(props) {
        const { task, index, lastIndex, canAuto, inflight, dragging, onGripDown, onSend, onDelete, onEdit, onMerge, onForce } = props
        const [editing, setEditing] = React.useState(false)
        const [expanded, setExpanded] = React.useState(false)
        // 决策轨迹默认展开（完整问答对可见）；单条问/答三行截断、可单独展开收起
        const [showTrace, setShowTrace] = React.useState(true)
        const [expandedTrace, setExpandedTrace] = React.useState({})
        const [draft, setDraft] = React.useState(task.text)
        const failed = task.status === 'failed'
        const interrupted = task.status === 'interrupted'
        const confirming = task.status === 'confirming'
        const running = task.status === 'running' || inflight
        const longText = !editing && task.text.length > TEXT_CLAMP
        const toggleTraceItem = (i) => {
          setExpandedTrace((prev) => {
            const next = { ...prev, [i]: !prev[i] }
            traceExpandedRef.current = next
            return next
          })
        }
        // Per-item 展开/收起 decision is DYNAMIC: an item gets the toggle only when
        // it actually exceeds 3 lines — structurally (>= 2 newlines) or because the
        // text wraps past 3 lines at the CURRENT panel width. Measured against the
        // real element (natural height vs clamped height), re-measured on trace
        // changes and on panel resize, so the chars-per-line threshold adapts to
        // any layout size instead of a hardcoded character count.
        const [traceLong, setTraceLong] = React.useState({})
        const traceEls = React.useRef({})
        const traceExpandedRef = React.useRef({})
        const traceListRef = React.useRef(null)
        const measureTrace = React.useCallback(() => {
          if (!Array.isArray(task.trace)) return
          setTraceLong((prev) => {
            const next = { ...prev }
            for (let i = 0; i < task.trace.length; i++) {
              if (traceExpandedRef.current[i]) continue // expanded: keep its flag
              const x = task.trace[i]
              const nl = typeof x.text === 'string' ? (x.text.match(/\n/g) || []).length : 0
              if (nl >= 2) { next[i] = true; continue }
              const el = traceEls.current[i]
              if (el) {
                // natural height with the clamp removed vs clamped height
                el.classList.add('measured')
                const natural = el.scrollHeight
                el.classList.remove('measured')
                const clamped = el.getBoundingClientRect().height
                next[i] = natural > clamped + 1
              }
            }
            return next
          })
        }, [task.trace])
        React.useEffect(() => { measureTrace() }, [measureTrace, showTrace])
        React.useEffect(() => {
          const el = traceListRef.current
          if (!el || typeof ResizeObserver === 'undefined') return
          const ro = new ResizeObserver(() => measureTrace())
          ro.observe(el)
          return () => ro.disconnect()
        }, [measureTrace])
        const save = () => {
          const t = draft.trim()
          if (t && t !== task.text) onEdit(task.id, t)
          setEditing(false)
          setExpanded(false) // re-measure the new content
        }
        const common = {
          className: 'pvq-row' + (failed ? ' failed' : '') + (interrupted ? ' interrupted' : '') + (confirming ? ' confirming' : '') + (running ? ' running' : '') + (dragging ? ' dragging' : ''),
          'data-pvq-id': task.id,
        }
        if (editing) {
          return React.createElement('div', common,
            React.createElement('div', { className: 'pvq-row-top' },
              React.createElement('span', { className: 'pvq-grip' }, '⠿'),
              React.createElement('span', { className: 'pvq-idx' }, String(index + 1)),
            ),
            React.createElement('textarea', {
              className: 'pvq-edit', value: draft, rows: 3, autoFocus: true,
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
                if (e.key === 'Escape') { setEditing(false); setExpanded(false) }
              },
            }),
            React.createElement('div', { className: 'pvq-actions' },
              React.createElement('button', { className: 'pvq-btn', onClick: save }, '保存'),
              React.createElement('button', { className: 'pvq-btn', onClick: () => { setEditing(false); setExpanded(false) } }, '取消'),
            ),
          )
        }
        const displayText = (!expanded && longText) ? task.text.slice(0, TEXT_CLAMP) + '。。。' : task.text
        return React.createElement('div', common,
          React.createElement('div', { className: 'pvq-row-top' },
            React.createElement('span', {
              className: 'pvq-grip', title: '拖拽排序',
              onPointerDown: (ev) => { if (!running) onGripDown(ev, index, task.id) },
            }, '⠿'),
            React.createElement('span', { className: 'pvq-idx' }, String(index + 1)),
            running ? React.createElement('span', { className: 'pvq-running' }, '执行中…') : null,
            confirming ? React.createElement('span', { className: 'pvq-warn', title: task.error || '待确认' }, '待确认') : null,
            interrupted ? React.createElement('span', { className: 'pvq-warn', title: task.error || '被打断' }, '打断') : null,
            failed ? React.createElement('span', { className: 'pvq-err', title: task.error || '执行失败' }, '失败') : null,
          ),
          React.createElement('div', {
            className: 'pvq-text' + (expanded ? ' expanded' : ''),
            title: '点击编辑',
            onClick: () => { if (!running) { setDraft(task.text); setEditing(true); setExpanded(false) } },
          }, displayText),
          longText ? React.createElement('button', {
            className: 'pvq-expand',
            onClick: () => setExpanded(!expanded),
          }, expanded ? '收拢 ▴' : '展开 ▾') : null,
          Array.isArray(task.trace) && task.trace.length > 0 ? React.createElement('div', { className: 'pvq-trace' },
            React.createElement('button', { className: 'pvq-expand', onClick: () => setShowTrace(!showTrace) },
              '决策轨迹（' + task.trace.length + ' 轮问答）' + (showTrace ? ' ▴' : ' ▾')),
            showTrace ? React.createElement('div', { className: 'pvq-trace-list', ref: traceListRef },
              task.trace.map((x, i) => {
                const traceExp = !!expandedTrace[i]
                const traceLong = !!traceLong[i]
                return React.createElement('div', { className: 'pvq-trace-item ' + (x.role === 'assistant' ? 'q' : 'a'), key: i },
                  React.createElement('span', { className: 'pvq-trace-role' }, x.role === 'assistant' ? '问' : '答'),
                  React.createElement('span', {
                    ref: (el) => { traceEls.current[i] = el },
                    className: 'pvq-trace-text' + (traceExp ? ' expanded' : '') + (traceLong ? ' long' : ''),
                    title: traceLong ? (traceExp ? '点击收拢' : '点击展开') : undefined,
                    onClick: () => { if (traceLong) toggleTraceItem(i) },
                  }, x.text),
                  traceLong ? React.createElement('button', { className: 'pvq-expand', onClick: () => toggleTraceItem(i) }, traceExp ? '收拢 ▴' : '展开 ▾') : null,
                )
              }),
            ) : null,
          ) : null,
          React.createElement('div', { className: 'pvq-actions' },
            !running ? React.createElement('button', { className: 'pvq-btn', onClick: () => { setDraft(task.text); setEditing(true) } }, '编辑') : null,
            running ? React.createElement('button', { className: 'pvq-force', title: '强制完成：立即移出队列（完成信号失效时的手动兜底）', onClick: () => onForce(task.id) }, '强制完成') : null,
            !canAuto && !failed && !interrupted && !running ? React.createElement('button', { className: 'pvq-send', onClick: () => onSend(task.id) }, '送出') : null,
            !running && index < lastIndex ? React.createElement('button', { className: 'pvq-merge', title: '合并任务', onClick: () => onMerge(task.id) }, '⧉') : null,
            React.createElement('button', { className: 'pvq-del', title: '删除', onClick: () => onDelete(task.id) }, '✕'),
          ),
        )
      }
    
      // ---------- config section ----------
      function ConfigSection(props) {
        const s = useSessionState(props.sid)
        const [loaded, setLoaded] = React.useState(false)
        const [wins, setWins] = React.useState([{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:00' }])
        const [daily, setDaily] = React.useState(false)
        const [useLocal, setUseLocal] = React.useState(true)
        const [utcText, setUtcText] = React.useState('8')
        const [xText, setXText] = React.useState('30')
        const [strict, setStrict] = React.useState(false)
        const [notify, setNotify] = React.useState(true)
        const [cmd, setCmd] = React.useState('')
        const [notifyBrowser, setNotifyBrowser] = React.useState(true)
        React.useEffect(() => {
          if (loaded || !s) return
          setLoaded(true)
          if (Array.isArray(s.peakWindows) && s.peakWindows.length) {
            setWins(s.peakWindows.map(w => ({ start: w.start, end: w.end })))
          }
          setDaily(s.peakDays === 'daily')
          setUseLocal(s.useLocalTime !== false)
          if (s.utcOffsetHours != null) setUtcText(String(s.utcOffsetHours))
          if (s.xMinutes != null) setXText(String(s.xMinutes))
          setStrict(!!s.strictMode)
          setNotify(s.notifyEnabled !== false)
          setCmd(s.notifyCommand || '')
          setNotifyBrowser(s.notifyBrowser !== false)
        }, [s, loaded])
        const commitNotify = () => call('set-notify', { enabled: notify, command: cmd, browser: notifyBrowser }).then(refresh).catch(() => {})
        // Guard a period-affecting change: if the new setting flips the current
        // time from peak to valley while tasks are queued (they would start
        // executing), ask first — protects against accidental edits.
        const confirmFlip = (previewArgs, doCommit) => {
          call('preview-period', previewArgs).then((r) => {
            const st = s || {}
            const queued = Array.isArray(st.tasks) ? st.tasks.length : 0
            if (r && r.ok && r.wasPeak && r.nowValley && r.canAuto && queued > 0 && !st.paused) {
              if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
                if (!window.confirm('时段改动后当前将变为谷段，队列中 ' + queued + ' 个任务会立即自动执行。确认修改？')) {
                  // cancelled: re-sync the local view from the server state
                  if (s && Array.isArray(s.peakWindows)) setWins(s.peakWindows.map(w => ({ start: w.start, end: w.end })))
                  return
                }
              }
            }
            doCommit()
          }).catch(() => { doCommit() })
        }
        const commitWindows = (next) => {
          const valid = next.every(w => /^\d{2}:\d{2}$/.test(w.start) && /^\d{2}:\d{2}$/.test(w.end))
          if (!valid) return
          confirmFlip({ windows: next }, () => call('set-peak-windows', { windows: next }).then(refresh).catch(() => {}))
        }
        const updWin = (i, key) => (e) => {
          const v = e.target.value
          const next = wins.map((w, j) => (j === i ? { start: w.start, end: w.end, [key]: v } : w))
          setWins(next)
          commitWindows(next)
        }
        const addWin = () => {
          const next = wins.concat([{ start: '09:00', end: '12:00' }])
          setWins(next)
          commitWindows(next)
        }
        const delWin = (i) => {
          const next = wins.filter((_, j) => j !== i)
          setWins(next)
          commitWindows(next)
        }
        const field = (name, control) => React.createElement('div', { className: 'pvq-field' },
          React.createElement('span', { className: 'pvq-name' }, name),
          React.createElement('span', { className: 'pvq-value' }, control),
        )
        return React.createElement('div', { className: 'pvq-config' },
          wins.map((w, i) => React.createElement('div', { className: 'pvq-window-row', key: i },
            React.createElement('input', { type: 'time', value: w.start, onChange: updWin(i, 'start') }),
            React.createElement('span', { style: { color: 'var(--dsw-alias-label-secondary,#888)' } }, '至'),
            React.createElement('input', { type: 'time', value: w.end, onChange: updWin(i, 'end') }),
            React.createElement('button', { className: 'pvq-win-del', title: '删除该时段', onClick: () => delWin(i) }, '✕'),
          )),
          React.createElement('button', { className: 'pvq-add', onClick: addWin }, '＋ 时段'),
          React.createElement('div', { className: 'pvq-hint' }, wins.length === 0 ? '无峰段-全天自动执行' : '峰段时段-其余时间为谷段'),
          field('周末也算峰段', React.createElement('input', {
            type: 'checkbox', checked: daily,
            onChange: (e) => {
              const v = e.target.checked
              setDaily(v)
              confirmFlip({ daily: v }, () => call('set-peak-days', { daily: v }).then(refresh).catch(() => {}))
            },
          })),
          field('本机时区', React.createElement('input', {
            type: 'checkbox', checked: useLocal,
            onChange: (e) => {
              const v = e.target.checked
              setUseLocal(v)
              confirmFlip({ useLocalTime: v }, () => call('set-timezone', { useLocalTime: v, utcOffsetHours: Number(utcText) || 8 }).then(refresh).catch(() => {}))
            },
          })),
          !useLocal ? field('时区偏移（小时）', React.createElement('input', {
            type: 'number', min: -12, max: 14, step: 1, value: utcText,
            onChange: (e) => {
              const raw = e.target.value
              setUtcText(raw)
              const v = Number(raw)
              if (Number.isFinite(v) && v >= -12 && v <= 14) {
                confirmFlip({ useLocalTime: false, utcOffsetHours: Math.round(v) }, () => call('set-timezone', { useLocalTime: false, utcOffsetHours: Math.round(v) }).then(refresh).catch(() => {}))
              }
            },
          })) : null,
          field('执行余量-距下一峰段超过 ' + xText + ' 分钟才自动执行', React.createElement('input', {
            type: 'number', min: 0, max: 1440, step: 1, value: xText,
            onChange: (e) => {
              const raw = e.target.value
              setXText(raw)
              const v = Number(raw)
              if (Number.isFinite(v) && v >= 0 && v <= 1440) call('set-x', { xMinutes: Math.round(v) }).then(refresh).catch(() => {})
            },
          })),
          field('严格校验-未检测到 __TASK_DONE__ 视为未完成', React.createElement('input', {
            type: 'checkbox', checked: strict,
            onChange: (e) => { const v = e.target.checked; setStrict(v); call('set-strict', { enabled: v }).then(refresh).catch(() => {}) },
          })),
          field('暂停通知-失败/打断/阻塞时提醒', React.createElement('input', {
            type: 'checkbox', checked: notify,
            onChange: (e) => { const v = e.target.checked; setNotify(v); commitNotify() },
          })),
          field('浏览器通知-系统级提醒（授权一次）', React.createElement('input', {
            type: 'checkbox', checked: notifyBrowser,
            onChange: (e) => {
              const v = e.target.checked
              setNotifyBrowser(v)
              commitNotify()
              // Permission must be requested from a user gesture; do it once here.
              if (v && typeof Notification !== 'undefined' && Notification.permission === 'default' && typeof Notification.requestPermission === 'function') {
                Notification.requestPermission().catch(() => {})
              }
            },
          })),
          React.createElement('div', { className: 'pvq-sub' },
            React.createElement('span', { className: 'pvq-sub-name' }, '自定义命令-暂停时执行（可选）'),
            React.createElement('textarea', {
              value: cmd, placeholder: '如 powershell -c "msg * 队列已暂停"',
              onChange: (e) => setCmd(e.target.value),
              onBlur: commitNotify,
            }),
          ),
          React.createElement('div', { className: 'pvq-hint' }, '暂停后每 30 分钟重复提醒；命令失败只记日志。'),
        )
      }
    
      // ---------- panel (tab / floating sidebar content) ----------
      function PvqPanel(props) {
        const sid = props.sessionId || registeredSession
        const s = useSessionState(sid)
        const u = useUi()
        React.useEffect(() => { ensureSession(props.sessionId) }, [props.sessionId])
        const [showConfig, setShowConfig] = React.useState(true)
        const [expanded, setExpanded] = React.useState(true)
        const [prevCount, setPrevCount] = React.useState(0)
        const [draft, setDraft] = React.useState('')
        // pointer-based drag reorder: works even where HTML5 DnD is unreliable
        const [order, setOrder] = React.useState(null) // live task-id array while dragging
        const [dragId, setDragId] = React.useState(null)
        const st = s || {}
        const tasks = Array.isArray(st.tasks) ? st.tasks : []
        const displayTasks = Array.isArray(order)
          ? order.map((id) => tasks.find((t) => t.id === id)).filter((t) => !!t)
          : tasks
        const paused = !!st.paused
        const period = st.period || {}
        const canAuto = !!period.canAuto
        const inValley = !!period.inValley
        const nextSecs = Number(inValley ? period.secondsToNextPeak : period.secondsToNextValley)
        const inflightId = st.inflightTaskId
        const enabled = !!st.enabled
        React.useEffect(() => {
          if (tasks.length > 0 && prevCount === 0) { setExpanded(true); openPanel() }
          setPrevCount(tasks.length)
        }, [tasks.length, prevCount])
    
        const onSend = (id) => call('send-task', { id }).then(refresh).catch(() => {})
        const onDelete = (id) => call('delete-task', { id }).then(refresh).catch(() => {})
        const onEdit = (id, text) => call('update-task', { id, text }).then(refresh).catch(() => {})
        const onMerge = (id) => call('merge-task', { id }).then(refresh).catch(() => {})
        const onForce = (id) => call('force-settle', { id }).then((r) => {
          if (r && r.settled) showForceNotice('已强制完成并移出队列')
          refresh()
        }).catch(() => {})
        const onContinue = () => call('continue-queue', {}).then(refresh).catch(() => {})
        const onToggle = () => setEnabled(!enabled)
        const onAdd = () => {
          const t = draft.trim()
          if (!t) return
          setDraft('')
          call('add-task', { text: t }).then((r) => {
            if (r && r.ok === false) {
              const why = r.reason === 'disabled' ? '队列已关闭，无法添加' : (r.reason === 'empty' ? '任务内容为空' : '无法添加任务')
              showForceNotice(why)
            }
            refresh()
          }).catch(() => {})
        }
        const onGripDown = (ev, index, id) => {
          if (ev.button !== 0 || typeof document === 'undefined' || typeof window === 'undefined') return
          ev.preventDefault()
          const ids = tasks.map((t) => t.id)
          setOrder(ids)
          setDragId(id)
          let current = ids.slice()
          const move = (me) => {
            try {
              const el = document.elementFromPoint(me.clientX, me.clientY)
              const row = el && el.closest ? el.closest('[data-pvq-id]') : null
              if (!row) return
              const overId = row.getAttribute('data-pvq-id')
              if (!overId || overId === id) return
              const from = current.indexOf(id)
              const to = current.indexOf(overId)
              if (from < 0 || to < 0) return
              const next = current.slice()
              next.splice(from, 1)
              next.splice(to, 0, id)
              current = next
              setOrder(next)
            } catch (e) {}
          }
          const up = () => {
            try { window.removeEventListener('pointermove', move) } catch (e) {}
            try { window.removeEventListener('pointerup', up) } catch (e) {}
            setDragId(null)
            setOrder(null)
            const fin = current.slice()
            const original = tasks.map((t) => t.id)
            const same = fin.length === original.length && fin.every((v, i) => v === original[i])
            if (!same) call('reorder-tasks', { ids: fin }).then(refresh).catch(() => {})
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }
    
        // Default off: compact state, no queue/config UI created until enabled.
        if (!enabled) {
          return React.createElement('div', { className: 'pvq-panel' },
            React.createElement('div', { className: 'pvq-panel-header' },
              React.createElement('span', { className: 'pvq-panel-title' },
                React.createElement('span', { className: 'pvq-dot' }),
                '峰谷排队'),
              React.createElement('button', { className: 'pvq-btn', onClick: onToggle, title: '总开关' }, '开启'),
            ),
            React.createElement('div', { className: 'pvq-status' },
              React.createElement('span', { className: 'pvq-tag' }, '已关闭'),
              React.createElement('span', { className: 'pvq-meta' }, '消息直接发送，不入队。'),
            ),
          )
        }
    
        const periodTag = paused ? '已暂停' : (inValley ? '谷段' : '峰段')
        const periodCls = paused ? 'paused' : (inValley ? 'valley' : 'peak')
        const autoLabel = paused ? '' : (inflightId ? '执行中' : (canAuto ? '自动执行' : '等待'))
        const status = React.createElement('div', { className: 'pvq-status' },
          React.createElement('span', { className: 'pvq-tag ' + periodCls }, periodTag),
          autoLabel ? React.createElement('span', { className: 'pvq-tag' }, autoLabel) : null,
          React.createElement('span', { className: 'pvq-meta' },
            (inValley ? '距下一峰段 ' : '距下一谷段 ') + fmtDur(nextSecs) + '｜队列 ' + tasks.length + ' 项' + (paused ? (st.pausedReason === 'task-confirming' ? '｜等待你的确认：发送消息即继续本任务' : '｜暂停中，新输入排队等待') : '') + (!st.agentFound ? '｜代理不可用' : '')),
        )
        const configHeader = React.createElement('div', { className: 'pvq-section-title', onClick: () => setShowConfig(!showConfig) },
          React.createElement('span', null, '时段与配置'),
          React.createElement('span', { className: 'pvq-caret' }, showConfig ? '▾' : '▸'),
        )
        const queueHeader = React.createElement('div', { className: 'pvq-section-title', onClick: () => setExpanded(!expanded) },
          React.createElement('span', null, '任务队列（' + tasks.length + '）'),
          React.createElement('span', { className: 'pvq-caret' }, expanded ? '▾' : '▸'),
        )
        const banner = paused ? React.createElement('div', { className: 'pvq-banner' },
          React.createElement('span', { className: 'pvq-banner-text' }, '队列已暂停：' + (PAUSE_REASONS[st.pausedReason] || st.pausedReason || '未知原因')),
          React.createElement('button', { className: 'pvq-continue', onClick: (ev) => { ev.stopPropagation(); onContinue() } }, '继续任务'),
        ) : null
        const addRow = React.createElement('div', { className: 'pvq-addrow' },
          React.createElement('input', {
            className: 'pvq-addinput', value: draft, placeholder: '添加任务…（回车）',
            onChange: (e) => setDraft(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') onAdd() },
          }),
          React.createElement('button', { className: 'pvq-btn', onClick: onAdd }, '添加'),
        )
        const list = expanded ? (displayTasks.length > 0
          ? React.createElement('div', { className: 'pvq-list' },
              displayTasks.map((t, i) => React.createElement(TaskRow, {
                key: t.id, task: t, index: i, lastIndex: displayTasks.length - 1, canAuto, inflight: t.id === inflightId,
                dragging: t.id === dragId,
                onGripDown, onSend, onDelete, onEdit, onMerge, onForce,
              })),
            )
          : React.createElement('div', { className: 'pvq-empty' }, '队列为空')) : null
        const notice = u && u.forceNotice ? React.createElement('div', { className: 'pvq-notice' }, u.forceNotice) : null
        return React.createElement('div', { className: 'pvq-panel' },
          React.createElement('div', { className: 'pvq-panel-header' },
            React.createElement('span', { className: 'pvq-panel-title' },
              React.createElement('span', { className: 'pvq-dot on' }),
              '峰谷排队'),
            React.createElement('button', { className: 'pvq-btn', onClick: onToggle, title: '总开关' }, '关闭'),
          ),
          status,
          notice,
          configHeader,
          showConfig ? React.createElement(ConfigSection, { sid }) : null,
          queueHeader,
          addRow,
          banner,
          list,
        )
      }
    
      // ---------- better-sidebar tab ----------
      function QueueTab(tabProps) {
        React.useEffect(() => {
          const store = tabProps.store
          if (store && typeof store.reduce === 'function') {
            try {
              store.reduce((state) => (state && state.panelOpen ? state : { ...state, panelOpen: true }))
            } catch (e) {}
          }
        }, [])
        const sessionId = tabProps.scope && tabProps.scope.sessionId
        return React.createElement(PvqPanel, { sessionId })
      }
    
      // ---------- self-built floating sidebar (no sidebar service available) ----------
      function FloatingSidebar() {
        const s = useSessionState(registeredSession)
        const u = useUi()
        if (!s || !s.enabled || !u.floatVisible) return null
        return React.createElement('div', { className: 'pvq-float' },
          React.createElement('div', { className: 'pvq-float-head' },
            React.createElement('span', { className: 'pvq-panel-title' },
              React.createElement('span', { className: 'pvq-dot on' }),
              '峰谷排队'),
            React.createElement('button', { className: 'pvq-btn', title: '收起', onClick: () => setUi({ floatVisible: false }) }, '✕'),
          ),
          React.createElement('div', { className: 'pvq-float-body' }, React.createElement(PvqPanel, {})),
        )
      }
    
      // ---------- registration ----------
      // Every registration goes through safeSlot so a slot-level conflict degrades
      // to a log line instead of failing apply(). The panel root is chosen
      // dynamically: a sidebar service tab when available, otherwise a self-built
      // floating sidebar on the additive shell.overlay layer.
      updatePanelMode()
      safeSlot('conversation.input.left', { name: 'conversation.input.left', id: 'pvq-toggle', order: 0 }, (props) => React.createElement(SwitchButton, props))
    
      ctx.interval(async () => {
        for (const sid of knownSessions) await refresh(sid)
        updatePanelMode()
        notifyCheck()
        stuckCheck()
      }, 1000)
      refresh(registeredSession)
      } catch (e) {
        console.error('[pvq] client core apply failed:', e)
      }
    }
    
    /**
     * dsh-peak-valley-queue — CLIENT entry (static install, web platform).
     *
     * Wires the shared client core (./client-core.js):
     *   - client→host RPC via fetch to the webServer routes: POST /pvq/<method>
     *     (the dynamic-runner arm uses host.call and is generated separately).
     */
    
    const name = 'dsh-peak-valley-queue'
    const inject = ['timer']
    
    async function callHost(method, args) {
      const res = await fetch('/pvq/' + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        cache: 'no-store',
        body: args === undefined ? undefined : JSON.stringify(args),
      })
      return res.json()
    }
    
    function apply(ctx) {
      try {
        createClientCore(ctx, callHost)
      } catch (error) {
        console.error('[pvq] client apply failed:', error)
      }
    }
    
    
    
    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  }
});
