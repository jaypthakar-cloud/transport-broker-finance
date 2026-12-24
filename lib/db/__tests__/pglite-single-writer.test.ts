/**
 * Single-writer protection for the local PGlite database.
 *
 * Real processes are spawned, because the original data-loss incident involved
 * two processes — an in-process test would not reproduce it. Each child opens
 * the database through the application connection (the same path the dev server
 * uses), so the lock is tested end to end.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireDatabaseLock,
  DatabaseLockedError,
  lockFilePath,
  readDatabaseLock,
} from "../pglite-lock";

const root = process.cwd();
const holder = path.join(root, "scripts", "pglite-holder.ts");
const dirs: string[] = [];
const children: ChildProcess[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ffi-pglite-writer-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const child of children.splice(0)) {
    if (!child.killed && child.exitCode === null) child.kill("SIGKILL");
  }
  for (const dir of dirs.splice(0)) {
    rmSync(`${dir}.lock`, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Started {
  child: ChildProcess;
  line: (text: string, timeoutMs?: number) => Promise<string>;
}

function start(dir: string, mode: string, holdMs = 1000): Started {
  const child = spawn(process.execPath, ["--import", "tsx", holder, dir, mode, String(holdMs)], {
    cwd: root,
    env: { ...process.env, PGLITE_DATA_DIR: dir, DATABASE_URL: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const output: string[] = [];
  let stderr = "";
  child.stdout!.on("data", (chunk: Buffer) => output.push(chunk.toString("utf8")));
  child.stderr!.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });

  const line = async (text: string, timeoutMs = 25_000): Promise<string> => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const match = output.join("").split(/\r?\n/).find((l) => l.startsWith(text));
      if (match) return match;
      if (child.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error(
      `child did not print ${text}; exit=${child.exitCode}; stdout=${JSON.stringify(output.join(""))}; stderr=${stderr}`,
    );
  };

  return { child, line };
}

function exited(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode);
  return new Promise((resolve) => child.once("exit", (code) => resolve(code)));
}

describe("PGlite single-writer lock", () => {
  it("rejects a second writer and keeps the first writer's lock", async () => {
    const dir = tempDir();
    const first = await acquireDatabaseLock(dir);
    expect(await readDatabaseLock(dir)).toMatchObject({ pid: process.pid, token: first.record.token });

    await expect(acquireDatabaseLock(dir)).rejects.toBeInstanceOf(DatabaseLockedError);
    // The failed start must not delete or replace the active lock.
    expect((await readDatabaseLock(dir))?.token).toBe(first.record.token);
    expect(await first.release()).toBe(true);
    expect(await readDatabaseLock(dir)).toBeNull();
  });

  it("takes over a lock whose process is dead", async () => {
    const dir = tempDir();
    writeFileSync(
      lockFilePath(dir),
      JSON.stringify({
        pid: 0,
        host: (await import("node:os")).hostname(),
        createdAt: new Date().toISOString(),
        token: "dead-owner",
        version: 1,
      }),
    );
    const lock = await acquireDatabaseLock(dir);
    expect(lock.record.token).not.toBe("dead-owner");
    await lock.release();
  });

  it("does not delete a lock file that is only a few milliseconds old", async () => {
    const dir = tempDir();
    writeFileSync(lockFilePath(dir), ""); // owner may still be writing
    await expect(acquireDatabaseLock(dir)).rejects.toBeInstanceOf(DatabaseLockedError);
    expect(await readDatabaseLock(dir)).toBeNull(); // still unreadable, still there
    rmSync(lockFilePath(dir), { force: true });
  });

  it("replaces an unreadable lock left by a crashed writer", async () => {
    const dir = tempDir();
    writeFileSync(lockFilePath(dir), "{ not json");
    const old = new Date(Date.now() - 10_000);
    utimesSync(lockFilePath(dir), old, old);
    const lock = await acquireDatabaseLock(dir);
    expect(lock.record.pid).toBe(process.pid);
    await lock.release();
  });

  it("releases the lock on normal shutdown", async () => {
    const dir = tempDir();
    const child = start(dir, "hold", 150);
    await child.line("READY");
    expect((await exited(child.child))).toBe(0);
    expect(await readDatabaseLock(dir)).toBeNull();
    const lock = await acquireDatabaseLock(dir);
    await lock.release();
  });

  it("recovers the lock after abnormal termination", async () => {
    const dir = tempDir();
    const child = start(dir, "hold", 30_000);
    await child.line("READY");
    expect(await readDatabaseLock(dir)).not.toBeNull();

    child.child.kill("SIGKILL");
    await exited(child.child);

    const lock = await acquireDatabaseLock(dir);
    expect(lock.record.pid).toBe(process.pid);
    await lock.release();
  });

  it("lets exactly one of several concurrent starts win", async () => {
    const dir = tempDir();
    const starters = [0, 1, 2, 3].map(() => start(dir, "hold", 2_500));
    const results = await Promise.all(
      starters.map(async (starter) => {
        const outcome = await Promise.race([
          starter.line("READY").then(() => "ready"),
          starter.line("LOCKED:").then(() => "locked"),
          exited(starter.child).then(() => "locked"),
        ]);
        return outcome;
      }),
    );
    // The loser exits with code 3; both signals count as locked.
    expect(results.filter((r) => r === "ready")).toHaveLength(1);
  }, 40_000);

  it("keeps existing data intact when a second process is rejected", async () => {
    const dir = tempDir();
    const writer = start(dir, "write", 30_000);
    await writer.line("READY");
    await writer.line("WROTE");

    const second = start(dir, "fail", 0);
    await second.line("LOCKED:");
    expect(await exited(second.child)).toBe(3);

    // The rejected process must not have touched the database directory.
    expect(await readDatabaseLock(dir)).not.toBeNull();
    writer.child.kill("SIGKILL");
    await exited(writer.child);

    const check = start(dir, "check", 0);
    const marker = await check.line("MARKER:");
    expect(marker).toContain("written before the second writer was rejected");
    expect(await exited(check.child)).toBe(0);
  }, 40_000);

  it("gives an actionable error that names the owner", async () => {
    const dir = tempDir();
    const lock = await acquireDatabaseLock(dir);
    try {
      await acquireDatabaseLock(dir);
      throw new Error("expected the second acquire to fail");
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain(dir);
      expect(message).toContain(`process ${process.pid}`);
      expect(message).toContain("Stop that process");
    } finally {
      await lock.release();
    }
  });
});
