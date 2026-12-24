/**
 * Single-writer lock for the embedded PGlite database.
 *
 * PGlite is a single-process database. Two processes on one data directory
 * corrupt the write-ahead log and the data is lost — this happened during
 * development. This module makes that impossible: a process must own a lock
 * file before it opens the database.
 *
 * Design:
 *  - The lock file `<data-dir>.lock` is created atomically with `wx` (fail if
 *    it exists), so only one process can win a concurrent start.
 *  - The file holds the owner's pid, host and a random token.
 *  - A lock is stale only when the owning process is provably gone (same host,
 *    `kill(pid, 0)` reports "no such process"). A lock whose owner is alive, or
 *    on another host, is never removed.
 *  - A lock file that is empty or unreadable is given a grace period, because
 *    the owner may still be writing it. After the grace period it is treated as
 *    a crashed writer and replaced.
 *  - Release deletes the file only if it still holds this owner's token, so a
 *    process can never delete a lock it does not own.
 */

import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, statSync } from "node:fs";
import { open, readFile, unlink } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";

export interface LockRecord {
  pid: number;
  host: string;
  createdAt: string;
  token: string;
  version: 1;
}

export interface LockHandle {
  readonly record: LockRecord;
  readonly path: string;
  release(): Promise<boolean>;
}

const CREATE_GRACE_MS = 2_000;
const RETRY_DELAY_MS = 75;

export class DatabaseLockedError extends Error {
  readonly code = "PGLITE_DATABASE_LOCKED";

  constructor(
    readonly databaseDir: string,
    readonly owner: LockRecord | null,
  ) {
    const who = owner
      ? `process ${owner.pid} on ${owner.host}, started ${owner.createdAt}`
      : "another process";
    super(
      `The local database at ${databaseDir} is already open by ${who}. ` +
        `Stop that process before you start another server. ` +
        `Do not delete ${lockFilePath(databaseDir)} while that process runs. ` +
        `If the process has crashed, the lock is removed automatically on the next start.`,
    );
    this.name = "DatabaseLockedError";
  }
}

export function lockFilePath(databaseDir: string): string {
  const resolved = path.resolve(databaseDir);
  const trimmed = resolved.replace(/[\\/]+$/, "") || resolved;
  return `${trimmed}.lock`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function parseRecord(raw: string): LockRecord | null {
  try {
    const value = JSON.parse(raw) as Partial<LockRecord>;
    if (
      value &&
      typeof value.pid === "number" &&
      typeof value.host === "string" &&
      typeof value.token === "string" &&
      typeof value.createdAt === "string"
    ) {
      return { ...value, version: 1 } as LockRecord;
    }
    return null;
  } catch {
    return null;
  }
}

async function readDatabaseLockFile(lockPath: string): Promise<LockRecord | null> {
  try {
    return parseRecord(await readFile(lockPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Read the current lock owner, or null when there is no lock file. */
export async function readDatabaseLock(databaseDir: string): Promise<LockRecord | null> {
  return readDatabaseLockFile(lockFilePath(databaseDir));
}

function ageMs(lockPath: string): number {
  try {
    return Date.now() - statSync(lockPath).mtimeMs;
  } catch {
    return 0;
  }
}

async function createLock(lockPath: string, record: LockRecord): Promise<LockHandle> {
  const handle = await open(lockPath, "wx", 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(record)}\n`, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  return {
    record,
    path: lockPath,
    release: () => releaseIfOwned(lockPath, record.token),
  };
}

async function releaseIfOwned(lockPath: string, token: string): Promise<boolean> {
  const current = await readDatabaseLockFile(lockPath);
  if (!current || current.token !== token) return false;
  try {
    await unlink(lockPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function removeStaleLock(lockPath: string, expectedToken: string | null): Promise<boolean> {
  // Re-read just before deleting: the owner may have been replaced meanwhile.
  const current = await readDatabaseLockFile(lockPath);
  if (expectedToken === null) {
    // Only remove a file that is still unreadable. A real writer that appeared
    // meanwhile keeps its lock.
    if (current !== null) return false;
    try {
      await unlink(lockPath);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT";
    }
  }
  if (!current || current.token !== expectedToken) return false;
  try {
    await unlink(lockPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    return false;
  }
}

/**
 * Take the writer lock for `databaseDir`. Throws DatabaseLockedError when a
 * live process holds it. Retries are bounded: one stale-lock takeover attempt.
 */
export async function acquireDatabaseLock(databaseDir: string): Promise<LockHandle> {
  const lockPath = lockFilePath(databaseDir);
  const record: LockRecord = {
    pid: process.pid,
    host: hostname(),
    createdAt: new Date().toISOString(),
    token: randomUUID(),
    version: 1,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await createLock(lockPath, record);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }

    let owner: LockRecord | null = null;
    try {
      owner = parseRecord(await readFile(lockPath, "utf8"));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") continue; // released between create and read
      throw error;
    }

    if (owner === null) {
      // A writer may be in the middle of writing its record.
      if (ageMs(lockPath) < CREATE_GRACE_MS) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      // Old and unreadable: the writer crashed before it could write.
      await removeStaleLock(lockPath, null);
      continue;
    }

    const sameHost = owner.host === hostname();
    const alive = sameHost && (owner.pid === process.pid || isProcessAlive(owner.pid));
    if (alive) throw new DatabaseLockedError(databaseDir, owner);

    if (!sameHost) {
      // Cannot prove a remote process is gone. Never break the lock.
      throw new DatabaseLockedError(databaseDir, owner);
    }

    // Same host, pid is gone: stale. Remove only this exact record.
    await removeStaleLock(lockPath, owner.token);
  }

  throw new DatabaseLockedError(databaseDir, await readDatabaseLock(databaseDir));
}

/** Best-effort synchronous release for process exit handlers. */
export function releaseDatabaseLockSync(lock: LockHandle): boolean {
  try {
    const raw = readFileSync(lock.path, "utf8");
    const current = parseRecord(raw);
    if (!current || current.token !== lock.record.token) return false;
    rmSync(lock.path, { force: true });
    return true;
  } catch {
    return false;
  }
}
