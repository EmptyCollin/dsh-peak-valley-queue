/**
 * dsh-peak-valley-queue — CLIENT entry (static install, web platform).
 *
 * Wires the shared client core (./client-core.js):
 *   - client→host RPC via fetch to the webServer routes: POST /pvq/<method>
 *     (the dynamic-runner arm uses host.call and is generated separately).
 */
import React from 'react'
import { createClientCore } from './client-core.js'

export const name = 'dsh-peak-valley-queue'
export const inject = ['timer']

async function callHost(method, args) {
  const res = await fetch('/pvq/' + method, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    body: args === undefined ? undefined : JSON.stringify(args),
  })
  return res.json()
}

export function apply(ctx) {
  try {
    createClientCore(ctx, callHost)
  } catch (error) {
    console.error('[pvq] client apply failed:', error)
  }
}

export default { name, inject, apply }
