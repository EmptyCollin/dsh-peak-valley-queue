/**
 * dsh-peak-valley-queue — dynamic-runner HOST body (generated artifact).
 * Regenerate with: node scripts/build-dynamic.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const hostBody = readFileSync(new URL('./dynamic-host-body.txt', import.meta.url), 'utf8')
export default { hostBody }
