"use client";
import { useEffect, useState } from "react";

type Row = { type: string; name: string; realm: string; pvp: boolean; here: boolean; map: string; x: number; y: number; hp: number; maxHp: number; ageSeconds: number; need: { more: number; stat: string; amount: number } | null };

const realmName = (r: string) => r.replace(/^(ASIA|EU|US)/, "$1 ");

export function BossRadar() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/eagle/radar");
        const body = (await response.json()) as { rows?: Row[]; error?: string };
        if (!alive) return;
        if (!response.ok) { setError(body.error || "Radar unavailable"); return; }
        setRows(body.rows || []); setError("");
      } catch { if (alive) setError("Radar unavailable"); }
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [open]);
  return (
    <div className="mt-2 rounded border border-amber-800/60 bg-[#07110f] p-2 text-xs text-emerald-100/80">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="font-mono text-[10px] uppercase text-amber-300">
        Boss radar · all servers {open ? "▾" : "▸"}
      </button>
      {open && <>
        {error && <p className="mt-1 text-rose-300">{error}</p>}
        {!error && !rows && <p className="mt-1 text-emerald-100/50">Loading…</p>}
        {!error && rows && !rows.length && <p className="mt-1 text-emerald-100/50">No bosses or rare monsters reported in the last 5 minutes.</p>}
        {!error && rows && rows.length > 0 && <ul className="mt-1 max-h-56 overflow-y-auto">
          {rows.map((r, i) => <li key={`${r.realm}-${r.type}-${i}`} className="flex flex-wrap justify-between gap-x-2 border-t border-emerald-900/40 py-0.5">
            <span className={r.need ? "text-amber-100" : ""}>{r.name}{r.need ? ` · ${r.need.more} for +${r.need.amount} ${r.need.stat}` : ""}</span>
            <span className={r.here ? "text-emerald-300" : "text-emerald-100/55"}>
              {r.here ? "your server" : realmName(r.realm)}{r.pvp ? " ⚠" : ""} · {r.map} {r.x},{r.y}{r.hp ? ` · ${Math.round(r.hp / 1000).toLocaleString("en-US")}k HP` : ""} · {r.ageSeconds}s ago
            </span>
          </li>)}
        </ul>}
        <p className="mt-1 text-emerald-100/40">Source: ALData (players sharing sightings). Highlighted entries still fill your Tracktrix. ⚠ = PvP server.</p>
      </>}
    </div>
  );
}
