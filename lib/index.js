/**
 * dsh-peak-valley-queue — HOST entry (static install).
 *
 * Wires the shared host core (./host-core.js) into the composition:
 *   - client→host RPC via webServer routes: POST /pvq/<method>
 *     (the same convention dsh-omni-bridge / dsh-session-mover use),
 *   - state files in the DSH data dir (~/.dsh/peak-valley-queue), never in
 *     the user's workspace files.
 */
import os from 'node:os'
import path from 'node:path'
import { createHostCore } from './host-core.js'

export const name = 'dsh-peak-valley-queue'
export const inject = ['timer']

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(payload))
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 4 * 1024 * 1024) throw new Error('request body too large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function routeFor(handler) {
  return async (request, response) => {
    try {
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, error: 'method not allowed' })
        return
      }
      const body = await readJsonBody(request)
      const result = await handler(body)
      sendJson(response, 200, result)
    } catch (error) {
      sendJson(response, 500, { ok: false, error: String((error && error.message) || error) })
    }
  }
}

export function apply(ctx) {
  try {
    const pending = []
    // DSH data dir: ${DSH_HOME:-$HOME/.dsh} — keeps queue state out of the
    // user's workspace (the web workspace root is often the Desktop).
    const storeBase = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    createHostCore(ctx, {
      handle(method, handler) {
        pending.push([method, handler])
      },
    }, { storeBase })
    ctx.inject(['webServer'], (hostCtx) => {
      const server = hostCtx.webServer
      if (!server || typeof server.register !== 'function') return
      for (const [method, handler] of pending) {
        try {
          server.register({
            kind: 'exact',
            path: '/pvq/' + method,
            handler: routeFor(handler),
          })
        } catch (error) {
          console.error('[pvq] route /pvq/' + method + ' register failed:', error)
        }
      }
    })
  } catch (error) {
    console.error('[pvq] host apply failed:', error)
  }
}

export default { name, inject, apply }
