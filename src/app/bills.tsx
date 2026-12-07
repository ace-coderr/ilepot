import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import {
  STORAGE_KEYS,
  billSchema,
  monthsUntil,
  readJson,
  savedPlanSchema,
  todayIso,
  writeJson,
  type Bill,
  type SavedPlan,
} from '../lib/bill';

/**
 * The example bill used on the landing page and wherever a visitor has not
 * entered their own. It is an input, clearly labelled "Example bill", never a
 * result: every figure derived from it comes from the engine.
 */
export const EXAMPLE = { label: 'Example bill', amountNgn: 1_200_000, months: 12, escalation: 0 } as const;

export interface ActivePlanInput {
  label: string;
  amountNgn: number;
  months: number;
  escalation: number;
  dueDate: string | null;
  isExample: boolean;
}

interface BillsState {
  bill: Bill | null;
  saveBill: (b: Bill) => boolean;
  clearBill: () => void;
  plans: SavedPlan[];
  savePlan: (p: SavedPlan) => boolean;
  removePlan: (id: string) => void;
  /** The user's bill as engine input, or the example bill when none is saved or it is no longer valid. */
  active: ActivePlanInput;
  /** Why the saved bill is not being used, if it isn't. */
  activeNote: string | null;
  storageOk: boolean;
}

const Ctx = createContext<BillsState | null>(null);

export function BillsProvider({ children }: { children: ReactNode }) {
  const [bill, setBill] = useState<Bill | null>(() => readJson(STORAGE_KEYS.bill, billSchema));
  const [plans, setPlans] = useState<SavedPlan[]>(() => readJson(STORAGE_KEYS.plans, z.array(savedPlanSchema)) ?? []);
  const [storageOk, setStorageOk] = useState(true);

  const saveBill = useCallback((b: Bill) => {
    setBill(b);
    const ok = writeJson(STORAGE_KEYS.bill, b);
    setStorageOk(ok);
    return ok;
  }, []);
  const clearBill = useCallback(() => {
    setBill(null);
    try {
      window.localStorage.removeItem(STORAGE_KEYS.bill);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }, []);
  const savePlan = useCallback(
    (p: SavedPlan) => {
      const next = [p, ...plans.filter((x) => x.id !== p.id)];
      setPlans(next);
      const ok = writeJson(STORAGE_KEYS.plans, next);
      setStorageOk(ok);
      return ok;
    },
    [plans],
  );
  const removePlan = useCallback(
    (id: string) => {
      const next = plans.filter((x) => x.id !== id);
      setPlans(next);
      setStorageOk(writeJson(STORAGE_KEYS.plans, next));
    },
    [plans],
  );

  const { active, activeNote } = useMemo(() => {
    const example: ActivePlanInput = { ...EXAMPLE, dueDate: null, isExample: true };
    if (!bill) return { active: example, activeNote: null };
    const months = monthsUntil(todayIso(), bill.dueDate);
    if (months < 1) {
      return {
        active: example,
        activeNote: `Your saved bill (${bill.label || 'untitled'}) is due too soon or has passed. Showing the example bill until you update it.`,
      };
    }
    return {
      active: {
        label: bill.label || 'Your bill',
        amountNgn: bill.amountNgn,
        months,
        escalation: bill.escalation,
        dueDate: bill.dueDate,
        isExample: false,
      },
      activeNote: null,
    };
  }, [bill]);

  const value = useMemo(
    () => ({ bill, saveBill, clearBill, plans, savePlan, removePlan, active, activeNote, storageOk }),
    [bill, saveBill, clearBill, plans, savePlan, removePlan, active, activeNote, storageOk],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBills(): BillsState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBills outside BillsProvider');
  return v;
}
