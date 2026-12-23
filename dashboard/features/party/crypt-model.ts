export type CryptRating = "green" | "yellow" | "red";
export interface CryptMobView {
  id: string; name: string; hp: number; attack: number; frequency: number; damage: string; count: number; roams: boolean; xp: number; drops: string;
  assessment?: { rating: CryptRating; reason: string };
}
export interface CryptView {
  settings: { enabled: boolean; mobs: string[]; maxRuns: number; minHpPercent: number; scout: boolean; fallback: "none" | "gear" | "hunt" | "monster"; fallbackMonster: string };
  run: { phase: string; runsDone: number; message: string; holder: string };
  keys: { total: number; holders: Record<string, number>; bank: number };
  party: { name: string; ctype: string; hp: number; map: string; online: boolean }[];
  mobs: CryptMobView[];
  selectedSafe: boolean;
}
export async function fetchCrypt(body?: Record<string, unknown>): Promise<CryptView> {
  const response = await fetch("/eagle/crypt", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const json = (await response.json()) as CryptView & { error?: string };
  if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
  return json;
}
