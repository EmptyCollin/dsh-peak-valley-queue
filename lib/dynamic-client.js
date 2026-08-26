/**
 * dsh-peak-valley-queue — dynamic-runner CLIENT body (generated artifact).
 * Regenerate with: node scripts/build-dynamic.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const clientBody = readFileSync(new URL('./dynamic-client-body.txt', import.meta.url), 'utf8')
export default { clientBody }
