/**
 * TLS configuration for the PostgreSQL/Supabase connection.
 *
 * Policy:
 *  - Certificate verification is always on when TLS is used.
 *  - There is no option that turns verification off. `DATABASE_SSL=disable`
 *    means "no TLS", and it is rejected in production.
 *  - The CA for the database provider comes from DATABASE_SSL_CA, given as a
 *    PEM string or a file path. Supabase (and most managed providers) need
 *    their own CA because Node does not trust it by default.
 *  - The platform trust store is used by default; a provider CA can be supplied
 *    when required. It never falls back to "accept any certificate".
 */

import { readFileSync } from "node:fs";
import path from "node:path";

export interface DatabaseTlsOptions {
  rejectUnauthorized: true;
  ca?: string | string[];
}

/** Environment access is kept narrow so tests can pass plain objects. */
export type DatabaseEnv = Record<string, string | undefined>;

function hasDatabaseUrl(env: DatabaseEnv): boolean {
  return [env.DATABASE_URL, env.POSTGRES_URL, env.POSTGRES_PRISMA_URL].some((value) => Boolean(value?.trim()));
}

export class InsecureDatabaseTlsError extends Error {
  readonly code = "DATABASE_TLS_INSECURE";

  constructor(message: string) {
    super(message);
    this.name = "InsecureDatabaseTlsError";
  }
}

const ALLOWED_MODES = new Set(["require", "verify", "verify-ca", "verify-full"]);

function isProduction(env: DatabaseEnv): boolean {
  return env.NODE_ENV === "production";
}

function loadCa(value: string): string {
  const trimmed = value.trim();
  if (trimmed.includes("-----BEGIN CERTIFICATE-----")) return trimmed;

  const file = path.resolve(trimmed);
  try {
    const contents = readFileSync(file, "utf8");
    if (!contents.includes("-----BEGIN CERTIFICATE-----")) {
      throw new Error(`DATABASE_SSL_CA file ${file} does not contain a PEM certificate`);
    }
    return contents;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new InsecureDatabaseTlsError(
      `DATABASE_SSL_CA is not a PEM certificate and could not be read as a file (${reason}). ` +
        `Set it to the provider CA bundle. Insecure TLS is not used as a fallback.`,
    );
  }
}

/**
 * Returns the `ssl` value for a `pg` Pool: `false` only when TLS is explicitly
 * disabled outside production, otherwise a verifying TLS configuration.
 * Throws for unsafe combinations so the app cannot start insecurely.
 */
export function databaseSslConfig(env: DatabaseEnv = process.env): false | DatabaseTlsOptions {
  if (!hasDatabaseUrl(env)) return false;

  const mode = (env.DATABASE_SSL ?? "require").trim().toLowerCase();

  if (mode === "disable") {
    if (isProduction(env)) {
      throw new InsecureDatabaseTlsError(
        "DATABASE_SSL=disable is not allowed in production. Use TLS with DATABASE_SSL=require and DATABASE_SSL_CA.",
      );
    }
    return false;
  }

  if (!ALLOWED_MODES.has(mode)) {
    throw new InsecureDatabaseTlsError(
      `Unknown DATABASE_SSL mode "${mode}". Use require, verify, verify-ca, verify-full or (development only) disable.`,
    );
  }

  if (isProduction(env) && env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new InsecureDatabaseTlsError(
      "NODE_TLS_REJECT_UNAUTHORIZED=0 disables TLS verification and is not allowed in production.",
    );
  }

  const caValue = env.DATABASE_SSL_CA?.trim();
  // Managed Postgres providers use publicly trusted certificates in most
  // setups. An optional provider CA overrides the trust bundle if needed.
  return caValue ? { rejectUnauthorized: true, ca: loadCa(caValue) } : { rejectUnauthorized: true };
}
