#!/usr/bin/env node
/**
 * dsh-peak-valley-queue — state-file TEST INJECTOR.
 *
 * Injects tasks / settings into a session's persistence file
 * (${DSH_HOME:-~/.dsh}/peak-valley-queue/<sessionId>.json) and, by default,
 * asks the RUNNING plugin to reload it (POST /pvq/reload-state) so the change
 * takes effect immediately — no restart, no page reload.
 *
 * Usage:
 *   node scripts/inject-state.mjs [options]
 *
 * Options:
 *   --task "<text>"            add one task (repeatable)
 *   --status <st>              status for the LAST --task:
 *                              pending | confirming | failed | interrupted
 *                              (default pending)
 *   --enabled true|false       set the queue switch
 *   --x <minutes>              set the valley margin (执行余量)
 *   --clear                    reset to defaults before injecting
 *   --session <sessionId>      target session; auto-detected via get-state
 *                              when omitted
 *   --file <path>              explicit state file (skips session detection)
 *   --no-reload                write the file only, do not call reload-state
 *
 * Examples:
 *   # clean slate: queue on, x=0, one confirming task + one pending task
 *   node scripts/inject-state.mjs --clear --enabled true --x 0 \
 *     --task "请给出方案并让我确认" --status confirming \
 *     --task "后续任务"
 *
 *   # just write a file for a specific session, no reload
 *   node scripts/inject-state.mjs --session session-xxxx \
 *     --task "只写文件不重载" --no-reload
 */
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const ALLOWED = ['pending', 'confirming', 'failed', 'interrupted']

function parseArgs(argv) {
  const out = { tasks: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--task') out.tasks.push({ text: next(), status: 'pending' })
    else if (a === '--status') {
      if (out.tasks.length === 0) die('--status must follow a --task')
      const st = next()
      if (!ALLOWED.includes(st)) die('--status must be one of: ' + ALLOWED.join(', '))
      out.tasks[out.tasks.length - 1].status = st
    } else if (a === '--session') out.session = next()
    else if (a === '--file') out.file = next()
    else if (a === '--enabled') out.enabled = next() === 'true'
    else if (a === '--x') out.x = Number(next())
    else if (a === '--clear') out.clear = true
    else if (a === '--no-reload') out.noReload = true
    else die('unknown arg: ' + a)
  }
  return out
}

function die(msg) {
  console.error('inject-state: ' + msg)
  process.exit(1)
}

function defaults() {
  return {
    version: 5,
    enabled: false,
    xMinutes: 30,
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

async function discoverSession() {
  try {
    const res = await fetch('http://127.0.0.1:3080/pvq/get-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      cache: 'no-store',
    })
    const data = await res.json()
    if (data && typeof data.sessionId === 'string' && data.sessionId) return data.sessionId
  } catch (e) {
    /* server not reachable */
  }
  return null
}

async function reloadState(sessionId) {
  try {
    const res = await fetch('http://127.0.0.1:3080/pvq/reload-state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId }),
      cache: 'no-store',
    })
    const data = await res.json()
    console.log('reload-state -> ' + JSON.stringify(data))
  } catch (e) {
    console.warn('reload-state failed (is DSH running?): ' + e.message)
  }
}

const opt = parseArgs(process.argv.slice(2))
const storeBase = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const storeDir = path.join(storeBase, 'peak-valley-queue')

let file = opt.file
let sessionId = opt.session
if (!file) {
  if (!sessionId) {
    sessionId = await discoverSession()
    if (!sessionId) die('cannot auto-detect the session (DSH not reachable); pass --session or --file')
  }
  file = path.join(storeDir, sessionId + '.json')
}

let state = defaults()
if (!opt.clear && fs.existsSync(file)) {
  try {
    const existing = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (existing && typeof existing === 'object') state = { ...state, ...existing, tasks: Array.isArray(existing.tasks) ? existing.tasks : [] }
  } catch (e) {
    console.warn('existing file unreadable, starting from defaults: ' + e.message)
  }
}
if (opt.clear) state = defaults()
if (opt.enabled !== undefined) state.enabled = opt.enabled
if (opt.x !== undefined) state.xMinutes = Math.max(0, Math.min(1440, Math.round(opt.x)))

for (const t of opt.tasks) {
  const text = String(t.text || '').trim()
  if (!text) continue
  const error = t.status === 'confirming' ? '等待用户确认（决策清单）' : (t.status === 'failed' ? '注入的测试失败' : (t.status === 'interrupted' ? '注入的测试打断' : null))
  state.tasks.push({
    id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    text,
    createdAt: Date.now(),
    status: t.status,
    error,
  })
}

fs.mkdirSync(path.dirname(file), { recursive: true })
fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n')
console.log('wrote ' + file)
console.log('  enabled=' + state.enabled + ' x=' + state.xMinutes + ' tasks=' + state.tasks.map((t) => t.status).join(','))

if (!opt.noReload && sessionId) await reloadState(sessionId)
