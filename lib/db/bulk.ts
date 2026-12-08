/** Small helper for batched inserts without one round trip per row. */

import type { SqlClient } from "./connection";

export async function insertRows(
  sql: SqlClient,
  table: string,
  columns: string[],
  rows: unknown[][],
  options: { onConflict?: string; returning?: boolean } = {},
): Promise<number> {
  if (rows.length === 0) return 0;

  const placeholders: string[] = [];
  const values: unknown[] = [];
  let index = 1;
  for (const row of rows) {
    const slots: string[] = [];
    for (let c = 0; c < columns.length; c += 1) {
      slots.push(`$${index}`);
      index += 1;
      values.push(row[c] ?? null);
    }
    placeholders.push(`(${slots.join(", ")})`);
  }

  const sqlText = `insert into ${table} (${columns.join(", ")}) values ${placeholders.join(", ")}${
    options.onConflict ? ` on conflict ${options.onConflict} do nothing` : ""
  }`;

  const result = await sql.query(sqlText, values);
  return result.rows.length;
}
