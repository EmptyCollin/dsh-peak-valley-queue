/**
 * repair-session.mjs — repair a DSH session whose event log contains DUPLICATE
 * user/message ids (a dsh-peak-valley-queue <=0.1.0 bug re-dispatched the same
 * task message id, and the conversation renderer throws
 *   "conversation Context … received more than one start Match"
 * when opening the history).
 *
 * Fix: keep the FIRST user/message event of each id, and RENAME the later
 * occurrences' `data.id` to a unique suffix (…~dup2, …~dup3). The renamed
 * messages keep their content and turns; the history loads again.
 *
 * ALSO invalidates the session projection cache (session_projcache.json) —
 * the cache is disposable by design ("never an authority") and rebuilds on
 * the next boot.
 *
 * RUN ONLY WHILE THE HARNESS IS STOPPED (the session file is append-only and
 * a live process would fight the rewrite).
 *
 * Usage:
 *   node scripts/repair-session.mjs <path-to-session.jsonl.zstd>
 *
 * The original file is backed up to <file>.bak-<timestamp>; the projection
 * cache to <dir>/session_projcache.json.bak-<timestamp>.
 */
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { readFileSync, writeFileSync, copyFileSync, renameSync, existsSync } from 'node:fs'
import { dirname, basename, join } from 'node:path'

const ZSTD_MAGIC = 4247762216
const CHECKSUM_OPTIONS = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }

function scanZstdFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) return { frames, tornStart: start }
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) throw new Error('corrupt session log: invalid frame magic at byte ' + offset)
    offset += 4
    if (offset === buffer.length) return { frames, tornStart: start }
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 24) !== 0) throw new Error('corrupt session log: reserved frame-header bit')
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 32) !== 0
    const checksum = (descriptor & 4) !== 0
    const dictionaryFlag = descriptor & 3
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? singleSegment ? 1 : 0 : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start }
    offset += remainingHeaderBytes
    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start }
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = blockHeader >>> 1 & 3
      const blockSize = blockHeader >>> 3
      if (blockType === 3) throw new Error('corrupt session log: reserved block type')
      const payloadBytes = blockType === 1 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start }
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start }
      offset += 4
    }
    frames.push({ start, end: offset })
  }
  return { frames }
}

function decompressAll(source) {
  const { frames, tornStart } = scanZstdFrames(source)
  if (tornStart !== undefined) console.log('[repair] NOTE: dropping an incomplete trailing frame at byte ' + tornStart)
  let out = ''
  for (const f of frames) out += zstdDecompressSync(source.subarray(f.start, f.end)).toString('utf8')
  return out
}

function compressAll(jsonl) {
  // One checksummed zstd frame per batch of JSONL lines (batched like the
  // persistence backend — smaller container, better compression). Frame
  // boundaries need not align with lines; the reader concatenates and parses
  // JSONL.
  const lines = jsonl.split('\n').filter((l) => l.trim() !== '')
  const parts = []
  const BATCH = 64
  for (let i = 0; i < lines.length; i += BATCH) {
    const batch = lines.slice(i, i + BATCH).join('\n') + '\n'
    parts.push(zstdCompressSync(Buffer.from(batch, 'utf8'), CHECKSUM_OPTIONS))
  }
  return Buffer.concat(parts)
}

function repair(jsonl) {
  const lines = jsonl.split('\n')
  const seenIds = new Map() // id -> count
  let renamed = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    let obj
    try { obj = JSON.parse(line) } catch { continue }
    if (!obj || obj.type !== 'user/message' || !obj.data || typeof obj.data.id !== 'string') continue
    const id = obj.data.id
    const n = (seenIds.get(id) || 0) + 1
    seenIds.set(id, n)
    if (n > 1) {
      obj.data.id = id + '~dup' + n
      lines[i] = JSON.stringify(obj)
      renamed++
    }
  }
  return { lines: lines.join('\n'), renamed, duplicatedIds: [...seenIds.entries()].filter(([, n]) => n > 1) }
}

const file = process.argv[2]
if (!file) {
  console.error('usage: node scripts/repair-session.mjs <path-to-session.jsonl.zstd>')
  process.exit(2)
}
if (!existsSync(file)) {
  console.error('file not found: ' + file)
  process.exit(2)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backup = file + '.bak-' + stamp
copyFileSync(file, backup)
console.log('[repair] backup written: ' + backup)

const source = readFileSync(file)
console.log('[repair] decompressing ' + source.length + ' bytes …')
const jsonl = decompressAll(source)
const { lines, renamed, duplicatedIds } = repair(jsonl)
if (renamed === 0) {
  console.log('[repair] no duplicate user/message ids found — nothing to repair.')
} else {
  console.log('[repair] renamed ' + renamed + ' duplicate user/message id(s):')
  for (const [id, n] of duplicatedIds) console.log('         ' + id + ' -> ' + n + ' occurrences (kept 1, renamed ' + (n - 1) + ')')
  const repaired = compressAll(lines)
  writeFileSync(file, repaired)
  console.log('[repair] repaired session written: ' + file + ' (' + repaired.length + ' bytes)')
}

// Invalidate the session projection cache (disposable by design — rebuilds on boot).
// Session file layout: $DSH_HOME/sessions/<workspace>/<sessionId>/session.jsonl.zstd
// so the cache lives at $DSH_HOME/storages/session_projcache.json (3 levels up).
const dshHome = dirname(dirname(dirname(dirname(file))))
const cachePath = join(dshHome, 'storages', 'session_projcache.json')
if (existsSync(cachePath)) {
  const cacheBackup = cachePath + '.bak-' + stamp
  copyFileSync(cachePath, cacheBackup)
  renameSync(cachePath, cacheBackup)
  console.log('[repair] projection cache moved aside: ' + cacheBackup + ' (rebuilds on next boot)')
} else {
  console.log('[repair] no session_projcache.json found at ' + cachePath + ' — nothing to invalidate')
}

console.log('')
console.log('[repair] done. Next steps:')
console.log('  1. Start the harness, open the repaired session — the history should load.')
console.log('  2. If anything looks wrong, restore the backup:')
console.log('     copy "' + backup + '" over "' + file + '"')
if (existsSync(join(dshHome, 'storages', 'session_projcache.json.bak-' + stamp))) {
  console.log('     and copy "' + join(dshHome, 'storages', 'session_projcache.json.bak-' + stamp) + '" back over session_projcache.json')
}
