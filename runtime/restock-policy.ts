/** Saved restock settings and client protocol, independent of native game objects. */
export interface SupplyPolicy { item: string; min: number; max: number }
export interface ElixirPolicy extends SupplyPolicy { autoConsume: boolean; autoAcquire: boolean }
export interface RestockPolicy {
  hp: SupplyPolicy;
  mp: SupplyPolicy;
  elixir?: ElixirPolicy;
  /** Ab welchem Anteil (0..1) die Charaktere HP-/MP-Traenke trinken. Leer = Standard der Rolle. */
  useBelow?: { hp?: number; mp?: number };
}
