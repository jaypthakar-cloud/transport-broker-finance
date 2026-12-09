/**
 * Database TLS policy. These are configuration tests: they prove that no
 * supported setting produces a connection that skips certificate checks,
 * including in production.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  databaseSslConfig,
  InsecureDatabaseTlsError,
  type DatabaseTlsOptions,
} from "../database-tls";

const PEM = [
  "-----BEGIN CERTIFICATE-----",
  "MIIBszCCAVmgAwIBAgIUfakecertificateforunittestsonly0000000000",
  "-----END CERTIFICATE-----",
].join("\n");

const dir = mkdtempSync(path.join(tmpdir(), "ffi-db-tls-"));
const caFile = path.join(dir, "ca.pem");
writeFileSync(caFile, `${PEM}\n`);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const base = { DATABASE_URL: "postgresql://user:secret@db.example.com:5432/postgres" };

describe("database TLS configuration", () => {
  it("uses TLS with verification by default", () => {
    const ssl = databaseSslConfig({ ...base, NODE_ENV: "development" }) as DatabaseTlsOptions;
    expect(ssl).not.toBe(false);
    expect(ssl.rejectUnauthorized).toBe(true);
  });

  it("accepts a CA file and a PEM string", () => {
    const fromFile = databaseSslConfig({ ...base, DATABASE_SSL_CA: caFile }) as DatabaseTlsOptions;
    expect(fromFile.rejectUnauthorized).toBe(true);
    expect(fromFile.ca).toContain("BEGIN CERTIFICATE");

    const inline = databaseSslConfig({ ...base, DATABASE_SSL_CA: PEM }) as DatabaseTlsOptions;
    expect(inline.ca).toContain("BEGIN CERTIFICATE");
  });

  it("refuses to start in production without a CA", () => {
    expect(() => databaseSslConfig({ ...base, NODE_ENV: "production" })).toThrow(InsecureDatabaseTlsError);
  });

  it("refuses to start in production with TLS disabled", () => {
    expect(() =>
      databaseSslConfig({ ...base, NODE_ENV: "production", DATABASE_SSL: "disable" }),
    ).toThrow(/not allowed in production/);
  });

  it("refuses NODE_TLS_REJECT_UNAUTHORIZED=0 in production", () => {
    expect(() =>
      databaseSslConfig({
        ...base,
        NODE_ENV: "production",
        DATABASE_SSL_CA: caFile,
        NODE_TLS_REJECT_UNAUTHORIZED: "0",
      }),
    ).toThrow(/NODE_TLS_REJECT_UNAUTHORIZED/);
  });

  it("rejects an unknown mode instead of guessing", () => {
    expect(() => databaseSslConfig({ ...base, DATABASE_SSL: "no-verify" })).toThrow(InsecureDatabaseTlsError);
  });

  it("rejects a CA path that is not a certificate", () => {
    expect(() => databaseSslConfig({ ...base, DATABASE_SSL_CA: path.join(dir, "missing.pem") })).toThrow(
      InsecureDatabaseTlsError,
    );
  });

  it("never returns a configuration with verification off", () => {
    const modes = ["require", "verify", "verify-ca", "verify-full"];
    for (const mode of modes) {
      for (const ca of [undefined, caFile, PEM]) {
        const ssl = databaseSslConfig({
          ...base,
          DATABASE_SSL: mode,
          DATABASE_SSL_CA: ca,
          NODE_ENV: "development",
        });
        expect(ssl === false || ssl.rejectUnauthorized === true).toBe(true);
      }
    }
  });

  it("disables TLS only when explicitly asked outside production", () => {
    expect(databaseSslConfig({ ...base, NODE_ENV: "development", DATABASE_SSL: "disable" })).toBe(false);
    expect(databaseSslConfig({ NODE_ENV: "production" })).toBe(false); // local PGlite, no DATABASE_URL
  });
});
