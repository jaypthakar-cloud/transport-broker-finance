/**
 * Business expenses: running cost, driver pay, maintenance, toll, office and other.
 *
 * One query for the list, one for a single row. Money is integer paise.
 */

import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { assertCanWrite } from "./access";
import { audit } from "./brokers";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";

export const EXPENSE_CATEGORIES = [
  "running",
  "driver",
  "maintenance",
  "toll",
  "office",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  category: ExpenseCategory;
  amountPaise: number;
  spentOn: string;
  paidTo: string | null;
  truckId: string | null;
  notes: string | null;
}

export interface ExpenseListOptions {
  category?: ExpenseCategory;
  monthOnly?: boolean;
  limit?: number;
}

function mapExpense(row: Record<string, unknown>): Expense {
  return {
    id: String(row.id),
    category: String(row.category) as ExpenseCategory,
    amountPaise: Number(row.amount_paise),
    spentOn: String(row.spent_on),
    paidTo: row.paid_to ? String(row.paid_to) : null,
    truckId: row.truck_id ? String(row.truck_id) : null,
    notes: row.notes ? String(row.notes) : null,
  };
}

export async function listExpenses(
  ctx: AppContext,
  options: ExpenseListOptions = {},
): Promise<Expense[]> {
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select id, category, amount_paise, to_char(spent_on, 'YYYY-MM-DD') as spent_on, paid_to, truck_id, notes
       from expenses
       where broker_id = $1
         and ($2::text is null or category = $2)
         and (not $3::boolean or spent_on >= date_trunc('month', current_date)::date)
       order by spent_on desc, created_at desc
       limit $4`,
      [ctx.orgId, options.category ?? null, options.monthOnly ?? false, limit],
    );
    return result.rows.map(mapExpense);
  });
}

export async function getExpense(ctx: AppContext, id: string): Promise<Expense | null> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select id, category, amount_paise, to_char(spent_on, 'YYYY-MM-DD') as spent_on, paid_to, truck_id, notes
       from expenses where broker_id = $1 and id = $2`,
      [ctx.orgId, id],
    );
    return result.rows[0] ? mapExpense(result.rows[0]) : null;
  });
}

export interface ExpenseInput {
  category: ExpenseCategory;
  amountPaise: number;
  spentOn: string;
  paidTo?: string | null;
  notes?: string | null;
}

function check(input: ExpenseInput): void {
  if (!EXPENSE_CATEGORIES.includes(input.category)) {
    throw new UserFacingError("Choose an expense category.");
  }
  // Zero is allowed: an expense can be saved with every field empty.
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise < 0) {
    throw new UserFacingError("Enter the amount in rupees, for example 5000.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.spentOn)) {
    throw new UserFacingError("Choose the date of the expense.");
  }
}

export async function createExpense(ctx: AppContext, input: ExpenseInput): Promise<string> {
  assertCanWrite(ctx);
  check(input);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `insert into expenses (broker_id, category, amount_paise, spent_on, paid_to, notes)
       values ($1, $2, $3, $4::date, $5, $6)
       returning id`,
      [
        ctx.orgId,
        input.category,
        input.amountPaise,
        input.spentOn,
        input.paidTo?.trim() || null,
        input.notes?.trim() || null,
      ],
    );
    const id = String(result.rows[0].id);
    await audit(sql, ctx, "expense.created", "expense", id, {
      category: input.category,
      amountPaise: input.amountPaise,
    });
    return id;
  });
}

export async function updateExpense(
  ctx: AppContext,
  id: string,
  input: ExpenseInput,
): Promise<void> {
  assertCanWrite(ctx);
  check(input);
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update expenses
       set category = $3, amount_paise = $4, spent_on = $5::date, paid_to = $6, notes = $7
       where broker_id = $1 and id = $2
       returning id`,
      [
        ctx.orgId,
        id,
        input.category,
        input.amountPaise,
        input.spentOn,
        input.paidTo?.trim() || null,
        input.notes?.trim() || null,
      ],
    );
    if (result.rows.length === 0) throw new NotFoundError("Expense");
    await audit(sql, ctx, "expense.updated", "expense", id, {
      category: input.category,
      amountPaise: input.amountPaise,
    });
  });
}

export async function deleteExpense(ctx: AppContext, id: string): Promise<void> {
  assertCanWrite(ctx);
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `delete from expenses where broker_id = $1 and id = $2 returning id`,
      [ctx.orgId, id],
    );
    if (result.rows.length === 0) throw new NotFoundError("Expense");
    await audit(sql, ctx, "expense.deleted", "expense", id, {});
  });
}
