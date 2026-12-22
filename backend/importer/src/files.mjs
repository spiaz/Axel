// Private files: safe opening, one read, exclusive creation, private staging.
import {
  closeSync, constants, chmodSync, fstatSync, linkSync, lstatSync, mkdtempSync, openSync,
  readSync, readdirSync, realpathSync, rmSync, unlinkSync, writeSync
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { LIMITS } from './constants.mjs'
import { refuse } from './errors.mjs'
import { sha256 } from './json.mjs'

const STAGE = '.axel-importer-stage-'
const environment = (code, path) => refuse(code, path, 'environment')

// True when no component of the path is a symbolic link.
function direct(path) {
  try { return realpathSync(path) === resolve(path) } catch { return null }
}

const identity = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')

// True when the path still names the very file that the descriptor holds: a rename over the path,
// a removal or a symbolic link leave the descriptor's own metadata unchanged on some file systems
// (ZFS does not touch the ctime of an unlinked inode that is still open), so only the path shows them.
function stillNamed(path, stat) {
  try {
    const named = lstatSync(path, { bigint: true })
    return named.isFile() && named.dev === stat.dev && named.ino === stat.ino
  } catch { return false }
}

// Reads a private regular file once. `role` names the argument in findings.
// The returned bytes are the ones that are hashed, parsed and staged.
export function readPrivateFile(path, role, hooks = {}) {
  let descriptor
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) environment('symbolic-link', role)
    if (!stat.isFile()) environment('not-a-regular-file', role)
  } catch (error) {
    if (error.name === 'Refusal') throw error
    environment('not-readable', role)
  }
  if (direct(path) === false) environment('symbolic-link', role)
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (error) {
    environment(error.code === 'ELOOP' ? 'symbolic-link' : 'not-readable', role)
  }
  try {
    const before = fstatSync(descriptor, { bigint: true })
    if (!before.isFile()) environment('not-a-regular-file', role)
    if (before.uid !== BigInt(process.getuid())) environment('not-owned-by-user', role)
    if ((before.mode & 0o077n) !== 0n) environment('permissions-too-open', role)
    if (before.size > BigInt(LIMITS.fileBytes)) refuse('file-too-large', role)
    hooks.afterStat?.(path)
    // One extra byte shows a file that grows during the read.
    const buffer = Buffer.alloc(Number(before.size) + 1)
    let length = 0
    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, null)
      if (count === 0) break
      length += count
    }
    hooks.afterRead?.(path)
    const after = fstatSync(descriptor, { bigint: true })
    if (length !== Number(before.size) || identity(before) !== identity(after) || !stillNamed(path, before)) environment('file-changed', role)
    const bytes = buffer.subarray(0, length)
    return { bytes, sha256: sha256(bytes), byteSize: length, inode: `${before.dev}:${before.ino}` }
  } catch (error) {
    if (error.name === 'Refusal') throw error
    return environment('not-readable', role)
  } finally {
    closeSync(descriptor)
  }
}

// The report's directory is the only place where the importer writes.
export function checkOutput(path) {
  const directory = dirname(resolve(path))
  let stat
  try { stat = lstatSync(directory) } catch (error) {
    environment(error.code === 'ENOENT' ? 'report-directory-missing' : 'not-readable', 'report')
  }
  if (stat.isSymbolicLink() || direct(directory) !== true) environment('symbolic-link', 'report')
  if (!stat.isDirectory()) environment('report-directory-missing', 'report')
  if (stat.uid !== process.getuid()) environment('not-owned-by-user', 'report')
  if (stat.mode & 0o077) environment('permissions-too-open', 'report')
  let exists = true
  try { lstatSync(path) } catch { exists = false }
  if (exists) environment('report-exists', 'report')
  return { directory, stale: readdirSync(directory).filter(name => name.startsWith(STAGE)).length }
}

// The mode applies from the creation on; a umask can only remove more bits.
// O_SYNC and not fsync: Node.js refuses fsync and fchmod under --permission.
function writeNew(path, bytes) {
  const descriptor = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_SYNC, 0o600)
  try {
    let written = 0
    while (written < bytes.length) written += writeSync(descriptor, bytes, written)
  } finally {
    closeSync(descriptor)
  }
}

// Publishes a complete report; never replaces a file.
export function publishReport(path, bytes) {
  const target = resolve(path)
  const temporary = join(dirname(target), `${STAGE}${randomUUID()}.report`)
  try {
    writeNew(temporary, bytes)
    linkSync(temporary, target)
  } catch (error) {
    environment(error.code === 'EEXIST' ? 'report-exists' : 'report-not-written', 'report')
  } finally {
    rmSync(temporary, { force: true })
  }
}

// A private copy of exact bytes for the planner, which needs a path.
export function stageWorkingFile(directory, bytes) {
  const stage = mkdtempSync(join(directory, STAGE))
  try {
    chmodSync(stage, 0o700)
    writeNew(join(stage, 'planner-working.json'), bytes)
    chmodSync(stage, 0o500)
  } catch (error) {
    removeStage(stage)
    throw error
  }
  // openWorking looks for the working file next to this path and does not read it.
  return { stage, referencePath: join(stage, 'planner-dataset.json'), workingPath: join(stage, 'planner-working.json') }
}

export function removeStage(stage) {
  if (!basename(stage).startsWith(STAGE)) throw new Error('not a stage')
  chmodSync(stage, 0o700)
  for (const name of readdirSync(stage)) unlinkSync(join(stage, name))
  rmSync(stage, { recursive: true })
}
