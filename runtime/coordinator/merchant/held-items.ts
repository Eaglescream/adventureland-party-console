/** Items, die eine Haendler-Markierung ("beim Haendler halten", z. B. fuer eine Gearplan-Uebergabe) auf genau diese Stufe festhaelt. */
export interface HeldState {
  merchantCharacter?: string | null;
  autoItemMarks?: Record<string, Record<string, unknown> | undefined>;
}
export function merchantHeldItems(state: HeldState): { name: string; level: number }[] {
  const marks = state.autoItemMarks?.[String(state.merchantCharacter)] || {};
  return Object.entries(marks).filter(([, mode]) => mode === 'merchant')
    .flatMap(([key]) => { const m = /^(.+)@\+(\d+)$/.exec(key); return m ? [{ name: m[1]!, level: Number(m[2]) }] : []; });
}
