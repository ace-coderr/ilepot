import { z } from 'zod';
import { addMonths, dayNumber } from '../engine/dates';

/** Bill limits. Above ₦1 trillion is not a household bill; beyond 10 years the history cannot speak to it. */
export const MAX_BILL_NGN = 1e12;
export const MAX_MONTHS = 120;
export const MAX_ESCALATION = 1; // 100% a year

export interface Bill {
  id: string;
  label: string;
  amountNgn: number;
  dueDate: string; // YYYY-MM-DD
  escalation: number; // yearly, fraction (0.2 = 20%)
  createdAt: string; // ISO
}

export interface BillInput {
  label: string;
  amountNgn: number | null;
  dueDate: string;
  escalation: number | null;
}

export interface BillValidation {
  ok: boolean;
  months: number;
  errors: Partial<Record<'amount' | 'dueDate' | 'escalation', string>>;
}

/** Today's UTC calendar date. */
export function todayIso(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * Number of whole monthly contributions that fit between `today` and `due`:
 * the largest n with today + n months ≤ due. 0 when due is less than a month away or past.
 */
export function monthsUntil(today: string, due: string): number {
  if (dayNumber(due) <= dayNumber(today)) return 0;
  let n = 0;
  while (n < 10_000 && dayNumber(addMonths(today, n + 1)) <= dayNumber(due)) n++;
  return n;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function validateBill(input: BillInput, today: string): BillValidation {
  const errors: BillValidation['errors'] = {};
  const a = input.amountNgn;
  if (a === null || !Number.isFinite(a)) errors.amount = 'Enter the bill amount in naira, for example 1,200,000.';
  else if (a <= 0) errors.amount = 'The bill must be more than ₦0.';
  else if (a > MAX_BILL_NGN) errors.amount = 'That is above ₦1 trillion. IléPot plans household bills such as rent and school fees.';

  let months = 0;
  if (!ISO.test(input.dueDate) || Number.isNaN(Date.parse(input.dueDate))) {
    errors.dueDate = 'Pick the date the bill is due.';
  } else if (dayNumber(input.dueDate) <= dayNumber(today)) {
    errors.dueDate = 'That date has already passed. Pick a future due date.';
  } else {
    months = monthsUntil(today, input.dueDate);
    if (months < 1) errors.dueDate = 'The bill is due in less than a month, so there is no monthly plan to test.';
    else if (months > MAX_MONTHS) errors.dueDate = 'Pick a date within 10 years. The NGN history cannot test longer plans.';
  }

  const g = input.escalation;
  if (g === null || !Number.isFinite(g)) errors.escalation = 'Enter a yearly increase, or 0.';
  else if (g < 0) errors.escalation = 'Use 0% or more.';
  else if (g > MAX_ESCALATION) errors.escalation = 'Use at most 100% a year.';

  return { ok: Object.keys(errors).length === 0, months, errors };
}

/** Contribution dates: start, start + 1 month, …, `months` of them. */
export function contributionDates(start: string, months: number): string[] {
  return Array.from({ length: Math.max(0, months) }, (_, k) => addMonths(start, k));
}

// ---------- persistence ----------

export const billSchema = z.object({
  id: z.string().min(1),
  label: z.string().max(80),
  amountNgn: z.number().positive().max(MAX_BILL_NGN),
  dueDate: z.string().regex(ISO),
  escalation: z.number().min(0).max(MAX_ESCALATION),
  createdAt: z.string(),
});

export const savedPlanSchema = z.object({
  id: z.string().min(1),
  bill: billSchema,
  asset: z.string().min(1),
  assetLabel: z.string(),
  startDate: z.string().regex(ISO),
  months: z.number().int().positive(),
  monthlyNgn: z.number().positive(),
  targetCoverRate: z.number().gt(0).max(1),
  coverRate: z.number().min(0).max(1),
  windows: z.number().int().nonnegative(),
  independentYears: z.number().int().nonnegative(),
  includeSingleSource: z.boolean(),
  savedAt: z.string(),
});
export type SavedPlan = z.infer<typeof savedPlanSchema>;

export const STORAGE_KEYS = { bill: 'ilepot:bill:v1', plans: 'ilepot:plans:v1' } as const;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // e.g. storage disabled by privacy settings
  }
}

export function readJson<T>(key: string, schema: z.ZodType<T>, storage: StorageLike | null = safeStorage()): T | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Returns false when the value could not be stored (quota, private mode). */
export function writeJson(key: string, value: unknown, storage: StorageLike | null = safeStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export type PlanStatus =
  | { kind: 'not-started'; nextDate: string; dated: number }
  | { kind: 'in-progress'; nextDate: string; dated: number }
  | { kind: 'all-dated'; dated: number }
  | { kind: 'due-passed'; dated: number };

/**
 * Where a saved plan stands on its own schedule, today. Counts how many
 * contribution dates have arrived; it says nothing about money moved.
 * Funded progress of a pot comes only from the chain (see lib/pot.ts).
 */
export function planStatus(plan: Pick<SavedPlan, 'startDate' | 'months' | 'bill'>, today: string): PlanStatus {
  const dates = contributionDates(plan.startDate, plan.months);
  const t = dayNumber(today);
  const dated = dates.filter((d) => dayNumber(d) <= t).length;
  if (t > dayNumber(plan.bill.dueDate)) return { kind: 'due-passed', dated };
  if (dated === dates.length) return { kind: 'all-dated', dated };
  const nextDate = dates[dated]!;
  return dated === 0 ? { kind: 'not-started', nextDate, dated } : { kind: 'in-progress', nextDate, dated };
}
