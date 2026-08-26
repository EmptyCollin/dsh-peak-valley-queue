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
     *   - session-header utility that reopens the panel (conversation.session.header.utilities),
     *   - the queue panel: status row + config section + task list with
     *     edit / delete / drag-sort / manual send / continue,
     *   - better-sidebar tab "峰谷排队" when ctx.betterSidebar is available
     *     (falls back to the right details column otherwise).
     *
     * CSS is injected through a plain <style> tag (works in both the static bundle
     * and the dynamic runner, no styles builtin needed).
     */
    
    function createClientCore(ctx, call) {
      // Safety net: an apply-time throw must NEVER fail the loader entry (a static
      // entry that throws at apply takes the whole plugin-set down). Any failure
      // degrades to a log line instead.
      try {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      const layout = ctx.get('layout')
      let bs = ctx.get('betterSidebar')
      let useTab = !!(bs && typeof bs.registerTab === 'function' && typeof bs.openTab === 'function')
    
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
    .pvq-list{display:flex;flex-direction:column;gap:3px;max-height:300px;overflow-y:auto}
    .pvq-row{display:flex;align-items:flex-start;gap:6px;padding:4px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,#f6f6f6);border:1px solid transparent}
    .pvq-row:hover{border-color:var(--dsw-alias-border-l1,#bbb)}
    .pvq-row.failed{border-color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-row.interrupted{border-color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-row.running{border-color:var(--dsw-alias-state-warn-primary,#f0a020)}
    .pvq-grip{cursor:grab;color:var(--dsw-alias-label-secondary,#888);flex:none}
    .pvq-idx{color:var(--dsw-alias-label-secondary,#888);min-width:16px;text-align:right;flex:none}
    .pvq-text{flex:1;min-width:0;word-break:break-word;white-space:pre-wrap;cursor:text}
    .pvq-err{color:var(--dsw-alias-state-error-primary,#e5484d);flex:none}
    .pvq-warn{color:var(--dsw-alias-state-warn-primary,#f0a020);flex:none}
    .pvq-running{color:var(--dsw-alias-state-warn-primary,#f0a020);flex:none}
    .pvq-send{padding:1px 10px;border-radius:6px;border:1px solid var(--dsw-alias-brand-primary,#5b8cff);background:transparent;color:var(--dsw-alias-brand-primary,#5b8cff);cursor:pointer;flex:none;font-size:12px}
    .pvq-send:hover{background:var(--dsw-alias-brand-primary,#5b8cff);color:#fff}
    .pvq-del{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#888);cursor:pointer;flex:none;padding:0 3px;font-size:12px}
    .pvq-del:hover{color:var(--dsw-alias-state-error-primary,#e5484d)}
    .pvq-edit{flex:1;min-width:0;border:1px solid var(--dsw-alias-border-l2,#999);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#222);font:inherit;padding:4px 6px;resize:vertical}
    .pvq-btn{padding:1px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,#999);background:transparent;color:var(--dsw-alias-label-primary,#222);cursor:pointer;flex:none;font-size:12px}
    .pvq-empty{color:var(--dsw-alias-label-secondary,#888);padding:6px 2px}`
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
    
      // ---------- shared store ----------
      const shared = { current: null }
      const subs = new Set()
      const notify = () => { for (const fn of subs) fn() }
      const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn) }
      async function refresh() {
        try {
          const s = await call('get-state', {})
          if (s && typeof s === 'object') {
            shared.current = s
            notify()
          }
        } catch (e) { /* host not ready yet */ }
      }
      let registeredSession = null
      function ensureSession(sessionId) {
        if (!sessionId || registeredSession === sessionId) return
        registeredSession = sessionId
        call('set-session', { sessionId }).then(() => refresh()).catch(() => {})
      }
      const openPanel = () => {
        if (useTab) {
          try { bs.openTab({ type: 'pvq-queue', title: '峰谷排队' }) } catch (e) {}
        } else if (layout) {
          layout.openDetails()
        }
      }
      const closePanel = () => {
        if (useTab) {
          try { bs.closeTab('pvq-queue') } catch (e) {}
        }
      }
      const setEnabled = (enabled) => {
        call('set-enabled', { enabled }).then(() => {
          refresh()
          if (enabled) openPanel()
          else closePanel()
        }).catch(() => {})
      }
    
      // Safe slot registration: a throwing register/inject must NEVER fail the
      // plugin's apply() — a static loader entry that throws at apply time takes
      // the whole plugin-set down with it ("failed to apply loader entry").
      // Returns the injection disposer (used to swap the dock fallback for the tab).
      function safeSlot(name, opts, render) {
        if (!slots) return null
        try {
          return slots.inject(name, () => {
            try {
              slots.register(opts, render)
            } catch (e) {
              console.error('[pvq] slot ' + name + ' register failed:', e)
            }
          })
        } catch (e) {
          console.error('[pvq] slot ' + name + ' inject failed:', e)
          return null
        }
      }
    
      // ---------- better-sidebar tab (preferred) ----------
      // The tab needs ctx.betterSidebar, which a profile may provide AFTER this
      // plugin's apply() runs (load order). Register the additive dock fallback at
      // apply time, then migrate to the tab as soon as the service appears.
      let dockDisposer = null
      function registerTabMode(bsNow) {
        useTab = true
        bs = bsNow
        if (dockDisposer) {
          try { dockDisposer() } catch (e) {}
          dockDisposer = null
        }
        try {
          ctx.effect(() => {
            try {
              bs.registerTab({
                id: 'pvq-queue',
                title: '峰谷排队',
                single: true,
                component: (tabProps) => React.createElement(QueueTab, tabProps),
              })
              bs.openTab({ type: 'pvq-queue', title: '峰谷排队' })
            } catch (e) {
              console.error('[pvq] tab setup failed:', e)
            }
            return () => {
              try { bs.closeTab('pvq-queue') } catch (e) {}
            }
          })
        } catch (e) {
          console.error('[pvq] tab effect failed:', e)
        }
        console.log('[pvq] switched to better-sidebar tab mode')
      }
      function checkTab() {
        if (useTab) return
        try {
          const bsNow = ctx.get('betterSidebar')
          if (bsNow && typeof bsNow.registerTab === 'function' && typeof bsNow.openTab === 'function') {
            registerTabMode(bsNow)
          }
        } catch (e) {}
      }
    
      // ---------- react helpers ----------
      function useShared() {
        const [s, setS] = React.useState(shared.current)
        React.useEffect(() => subscribe(() => setS(shared.current)), [])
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
        const s = useShared()
        React.useEffect(() => { ensureSession(props.sessionId) }, [props.sessionId])
        const owner = s && s.ownerSessionId
        if (owner && props.sessionId && owner !== props.sessionId) return null
        const enabled = !!(s && s.enabled)
        const count = s && s.tasks ? s.tasks.length : 0
        return React.createElement('button', {
          className: 'pvq-toggle' + (enabled ? ' on' : ''),
          title: '峰谷任务排队：' + (enabled ? '已开启（新消息进入队列，谷段自动发送）' : '已关闭（消息直接发送）') + (count > 0 ? '｜队列 ' + count + ' 项，侧栏页签查看' : '｜侧栏页签查看队列与配置'),
          onClick: () => setEnabled(!enabled),
        },
          React.createElement('span', { className: 'pvq-dot' }),
          React.createElement('span', { className: 'pvq-toggle-label' }, '峰谷排队'),
          count > 0 ? React.createElement('span', { className: 'pvq-badge' }, String(count)) : null,
        )
      }
    
      // ---------- header utility: open the queue tab ----------
      function UtilitiesButton() {
        return React.createElement('button', {
          className: 'pvq-util',
          title: '打开侧栏「峰谷排队」页签',
          onClick: () => openPanel(),
        }, '峰谷队列')
      }
    
      // ---------- task row ----------
      function TaskRow(props) {
        const { task, index, canAuto, inflight, drag, onSend, onDelete, onEdit } = props
        const [editing, setEditing] = React.useState(false)
        const [draft, setDraft] = React.useState(task.text)
        const failed = task.status === 'failed'
        const interrupted = task.status === 'interrupted'
        const running = task.status === 'running' || inflight
        const save = () => {
          const t = draft.trim()
          if (t && t !== task.text) onEdit(task.id, t)
          setEditing(false)
        }
        const common = {
          className: 'pvq-row' + (failed ? ' failed' : '') + (interrupted ? ' interrupted' : '') + (running ? ' running' : ''),
          draggable: !editing && !running,
          onDragStart: (ev) => { drag.index = index; ev.dataTransfer.effectAllowed = 'move' },
          onDragOver: (ev) => { ev.preventDefault() },
          onDrop: (ev) => {
            ev.preventDefault()
            const from = drag.index
            if (from === undefined || from === index) return
            const ids = (shared.current && shared.current.tasks ? shared.current.tasks : []).map(t => t.id)
            const arr = ids.slice()
            const [moved] = arr.splice(from, 1)
            arr.splice(index, 0, moved)
            call('reorder-tasks', { ids: arr }).then(refresh).catch(() => {})
          },
        }
        if (editing) {
          return React.createElement('div', common,
            React.createElement('span', { className: 'pvq-grip' }, '⠿'),
            React.createElement('textarea', {
              className: 'pvq-edit', value: draft, rows: 2, autoFocus: true,
              onChange: (e) => setDraft(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
                if (e.key === 'Escape') setEditing(false)
              },
            }),
            React.createElement('button', { className: 'pvq-btn', onClick: save }, '保存'),
            React.createElement('button', { className: 'pvq-btn', onClick: () => setEditing(false) }, '取消'),
          )
        }
        return React.createElement('div', common,
          React.createElement('span', { className: 'pvq-grip', title: '拖拽排序' }, '⠿'),
          React.createElement('span', { className: 'pvq-idx' }, String(index + 1)),
          React.createElement('span', { className: 'pvq-text', title: '点击编辑', onClick: () => { if (!running) { setDraft(task.text); setEditing(true) } } }, task.text),
          running ? React.createElement('span', { className: 'pvq-running' }, '执行中…') : null,
          interrupted ? React.createElement('span', { className: 'pvq-warn', title: task.error || '被打断' }, '打断') : null,
          failed ? React.createElement('span', { className: 'pvq-err', title: task.error || '执行失败' }, '失败') : null,
          !canAuto && !failed && !interrupted && !running ? React.createElement('button', { className: 'pvq-send', onClick: () => onSend(task.id) }, '送出') : null,
          React.createElement('button', { className: 'pvq-del', title: '删除', onClick: () => onDelete(task.id) }, '✕'),
        )
      }
    
      // ---------- config section ----------
      function ConfigSection() {
        const s = useShared()
        const [loaded, setLoaded] = React.useState(false)
        const [p1s, setP1s] = React.useState('09:00')
        const [p1e, setP1e] = React.useState('12:00')
        const [p2s, setP2s] = React.useState('14:00')
        const [p2e, setP2e] = React.useState('18:00')
        const [daily, setDaily] = React.useState(false)
        const [useLocal, setUseLocal] = React.useState(true)
        const [utcText, setUtcText] = React.useState('8')
        const [xText, setXText] = React.useState('30')
        const [strict, setStrict] = React.useState(false)
        const [notify, setNotify] = React.useState(false)
        const [cmd, setCmd] = React.useState('')
        React.useEffect(() => {
          if (loaded || !s) return
          setLoaded(true)
          if (s.peak1Start) setP1s(s.peak1Start)
          if (s.peak1End) setP1e(s.peak1End)
          if (s.peak2Start) setP2s(s.peak2Start)
          if (s.peak2End) setP2e(s.peak2End)
          setDaily(s.peakDays === 'daily')
          setUseLocal(s.useLocalTime !== false)
          if (s.utcOffsetHours != null) setUtcText(String(s.utcOffsetHours))
          if (s.xMinutes != null) setXText(String(s.xMinutes))
          setStrict(!!s.strictMode)
          setNotify(!!s.notifyEnabled)
          setCmd(s.notifyCommand || '')
        }, [s, loaded])
        const commitNotify = () => call('set-notify', { enabled: notify, command: cmd }).then(refresh).catch(() => {})
        const time = (key, set) => (e) => {
          const x = e.target.value
          set(x)
          if (!/^\d{2}:\d{2}$/.test(x)) return
          const next = { start1: p1s, end1: p1e, start2: p2s, end2: p2e }
          next[key] = x
          call('set-peak', next).then(refresh).catch(() => {})
        }
        const field = (name, control) => React.createElement('div', { className: 'pvq-field' },
          React.createElement('span', { className: 'pvq-name' }, name),
          React.createElement('span', { className: 'pvq-value' }, control),
        )
        const timeInput = (value, onChange) => React.createElement('input', { type: 'time', value, onChange })
        return React.createElement('div', { className: 'pvq-config' },
          field('峰段① 开始时间', timeInput(p1s, time('start1', setP1s))),
          field('峰段① 结束时间', timeInput(p1e, time('end1', setP1e))),
          field('峰段② 开始时间', timeInput(p2s, time('start2', setP2s))),
          field('峰段② 结束时间', timeInput(p2e, time('end2', setP2e))),
          React.createElement('div', { className: 'pvq-hint' }, '官方规则：北京时间工作日 09:00–12:00、14:00–18:00 为峰段，其余（含周末/午休/夜间）为谷段。可自定义。'),
          field('周末也算峰段（默认仅周一至周五）', React.createElement('input', {
            type: 'checkbox', checked: daily,
            onChange: (e) => { const v = e.target.checked; setDaily(v); call('set-peak-days', { daily: v }).then(refresh).catch(() => {}) },
          })),
          field('使用本机时区（默认）', React.createElement('input', {
            type: 'checkbox', checked: useLocal,
            onChange: (e) => { const v = e.target.checked; setUseLocal(v); call('set-timezone', { useLocalTime: v, utcOffsetHours: Number(utcText) || 8 }).then(refresh).catch(() => {}) },
          })),
          !useLocal ? field('时区偏移（小时，北京时间 = 8）', React.createElement('input', {
            type: 'number', min: -12, max: 14, step: 1, value: utcText,
            onChange: (e) => {
              const raw = e.target.value
              setUtcText(raw)
              const v = Number(raw)
              if (Number.isFinite(v) && v >= -12 && v <= 14) call('set-timezone', { useLocalTime: false, utcOffsetHours: Math.round(v) }).then(refresh).catch(() => {})
            },
          })) : null,
          field('自动执行余量 x（分钟）', React.createElement('input', {
            type: 'number', min: 0, max: 1440, step: 1, value: xText,
            onChange: (e) => {
              const raw = e.target.value
              setXText(raw)
              const v = Number(raw)
              if (Number.isFinite(v) && v >= 0 && v <= 1440) call('set-x', { xMinutes: Math.round(v) }).then(refresh).catch(() => {})
            },
          })),
          React.createElement('div', { className: 'pvq-hint' }, '谷段内距下一峰段大于 x 分钟才自动执行，否则任务进入“等待”。'),
          field('严格完成校验', React.createElement('input', {
            type: 'checkbox', checked: strict,
            onChange: (e) => { const v = e.target.checked; setStrict(v); call('set-strict', { enabled: v }).then(refresh).catch(() => {}) },
          })),
          React.createElement('div', { className: 'pvq-hint' }, '开启后派发任务时会向模型注入完成约定指令：任务完成后回复末尾输出 __TASK_DONE__，无法完成则输出 __TASK_NEED_MORE__。未检测到标志视为未完成（标记“打断”）。标志会显示在对话回复末尾。'),
          field('任何暂停时执行通知命令（可选）', React.createElement('input', {
            type: 'checkbox', checked: notify,
            onChange: (e) => { const v = e.target.checked; setNotify(v); call('set-notify', { enabled: v, command: cmd }).then(refresh).catch(() => {}) },
          })),
          React.createElement('textarea', {
            value: cmd, placeholder: '一行命令：POSIX 用 bash，Windows 用 PowerShell（如 powershell -c "msg * 队列已暂停"）',
            onChange: (e) => setCmd(e.target.value),
            onBlur: commitNotify,
          }),
          React.createElement('div', { className: 'pvq-hint' }, '暂停（失败/打断/阻塞）时在本机沙箱内执行此命令：受限操作可能失败或触发授权确认，命令本身也可能导致一次新的暂停。仅记录日志，不影响队列。'),
        )
      }
    
      // ---------- panel (used by the tab and the fallback details slot) ----------
      function PvqPanel(props) {
        const s = useShared()
        React.useEffect(() => { ensureSession(props.sessionId) }, [props.sessionId])
        const [showConfig, setShowConfig] = React.useState(true)
        const [expanded, setExpanded] = React.useState(true)
        const [prevCount, setPrevCount] = React.useState(0)
        const drag = { index: undefined }
        const st = s || {}
        const owner = st.ownerSessionId
        if (owner && props.sessionId && owner !== props.sessionId) return null
        const tasks = Array.isArray(st.tasks) ? st.tasks : []
        const paused = !!st.paused
        const period = st.period || {}
        const canAuto = !!period.canAuto
        const inValley = !!period.inValley
        const secs = Number(period.secondsToNextPeak)
        const inflightId = st.inflightTaskId
        const enabled = !!st.enabled
        React.useEffect(() => {
          if (tasks.length > 0 && prevCount === 0) { setExpanded(true); openPanel() }
          setPrevCount(tasks.length)
        }, [tasks.length, prevCount])
    
        const onSend = (id) => call('send-task', { id }).then(refresh).catch(() => {})
        const onDelete = (id) => call('delete-task', { id }).then(refresh).catch(() => {})
        const onEdit = (id, text) => call('update-task', { id, text }).then(refresh).catch(() => {})
        const onContinue = () => call('continue-queue', {}).then(refresh).catch(() => {})
        const onToggle = () => setEnabled(!enabled)
    
        const periodTag = paused ? '已暂停' : (inValley ? '谷段' : '峰段')
        const periodCls = paused ? 'paused' : (inValley ? 'valley' : 'peak')
        const autoLabel = !enabled ? '已关闭' : (paused ? '' : (inflightId ? '执行中' : (canAuto ? '自动执行' : '等待')))
        const status = React.createElement('div', { className: 'pvq-status' },
          React.createElement('span', { className: 'pvq-tag ' + periodCls }, periodTag),
          autoLabel ? React.createElement('span', { className: 'pvq-tag' }, autoLabel) : null,
          React.createElement('span', { className: 'pvq-meta' },
            '距下一峰段 ' + fmtDur(secs) + '｜队列 ' + tasks.length + ' 项' + (paused ? '｜新输入已被忽略' : '') + (!st.agentFound ? '｜代理不可用' : '')),
        )
        const configHeader = React.createElement('div', { className: 'pvq-section-title', onClick: () => setShowConfig(!showConfig) },
          React.createElement('span', null, '时段与配置'),
          React.createElement('span', { className: 'pvq-caret' }, showConfig ? '▾' : '▸'),
        )
        const queueHeader = React.createElement('div', { className: 'pvq-section-title', onClick: () => setExpanded(!expanded) },
          React.createElement('span', null, '任务队列（' + tasks.length + '）'),
          React.createElement('span', { className: 'pvq-caret' }, expanded ? '▾' : '▸'),
        )
        const PAUSE_REASONS = { 'task-failed': '任务执行失败', 'task-interrupted': '任务被打断（未完成）', 'task-blocked': '任务阻塞超时' }
        const banner = paused ? React.createElement('div', { className: 'pvq-banner' },
          React.createElement('span', { className: 'pvq-banner-text' }, '队列已暂停：' + (PAUSE_REASONS[st.pausedReason] || st.pausedReason || '未知原因')),
          React.createElement('button', { className: 'pvq-continue', onClick: (ev) => { ev.stopPropagation(); onContinue() } }, '继续任务'),
        ) : null
        const list = expanded ? (tasks.length > 0
          ? React.createElement('div', { className: 'pvq-list' },
              tasks.map((t, i) => React.createElement(TaskRow, {
                key: t.id, task: t, index: i, canAuto, inflight: t.id === inflightId,
                drag, onSend, onDelete, onEdit,
              })),
            )
          : React.createElement('div', { className: 'pvq-empty' }, '队列为空。开启开关后，输入框发送的消息将进入此处，谷段自动发出。')) : null
        return React.createElement('div', { className: 'pvq-panel' },
          React.createElement('div', { className: 'pvq-panel-header' },
            React.createElement('span', { className: 'pvq-panel-title' },
              React.createElement('span', { className: 'pvq-dot' + (enabled ? ' on' : '') }),
              '峰谷排队'),
            React.createElement('button', { className: 'pvq-btn', onClick: onToggle, title: '总开关' }, enabled ? '关闭' : '开启'),
          ),
          status,
          configHeader,
          showConfig ? React.createElement(ConfigSection, null) : null,
          queueHeader,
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
    
      // ---------- registration ----------
      // Every registration goes through safeSlot so a slot-level conflict (e.g. a
      // single seat already occupied at the same priority) degrades to a log line
      // instead of failing apply(). The no-better-sidebar fallback uses the
      // additive composer dock (a LIST slot), never the single `details` seat.
      if (useTab) {
        registerTabMode(bs)
      } else {
        dockDisposer = safeSlot('conversation.input.dock', { name: 'conversation.input.dock', id: 'pvq-queue', order: 21 }, (props) => React.createElement(PvqPanel, { sessionId: props.sessionId }))
      }
      safeSlot('conversation.input.left', { name: 'conversation.input.left', id: 'pvq-toggle', order: 0 }, (props) => React.createElement(SwitchButton, props))
      safeSlot('conversation.session.header.utilities', { name: 'conversation.session.header.utilities', id: 'pvq-open', order: 0 }, () => React.createElement(UtilitiesButton, null))
    
      ctx.interval(() => {
        refresh()
        checkTab()
      }, 1000)
      refresh()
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
