/**
 * Pots stored in this browser (plan, commitment, public reference key and
 * public pot address; nothing secret). A tiny external store so the Plan and
 * Pot pages share it without putting it in the landing bundle.
 */
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { readJson, writeJson } from '../lib/bill';
import { POTS_KEY, potSchema, type Pot } from '../lib/pot';

let pots: Pot[] = readJson(POTS_KEY, z.array(potSchema)) ?? [];
const listeners = new Set<() => void>();

function set(next: Pot[]): boolean {
  pots = next;
  listeners.forEach((l) => l());
  return writeJson(POTS_KEY, next);
}

export function savePot(p: Pot): boolean {
  return set([p, ...pots.filter((x) => x.id !== p.id && x.planId !== p.planId)]);
}
export function updatePot(id: string, patch: Partial<Pick<Pot, 'potAddress'>>): boolean {
  return set(pots.map((p) => (p.id === id ? { ...p, ...patch } : p)));
}
export function removePot(id: string): void {
  set(pots.filter((p) => p.id !== id));
}

export function usePots(): Pot[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pots,
  );
}
