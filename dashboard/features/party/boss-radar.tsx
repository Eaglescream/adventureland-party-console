"use client";
import { useEffect, useState } from "react";

type Row = { type: string; name: string; realm: string; pvp: boolean; here: boolean; map: string; x: number; y: number; hp: number; maxHp: number; ageSeconds: number; need: { more: number; stat: string; amount: number } | null; deadly: boolean };
type View = { rows?: Row[]; error?: string; away?: string | null; message?: string };

const realmName = (r: string) => r.replace(/^(ASIA|EU|US)/, "$1 ");

export function BossRadar() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [trip, setTrip] = useState<{ away: string | null; message: string }>({ away: null, message: "" });
  const [sending, setSending] = useState(false);
  const apply = (body: View) => { setRows(body.rows || []); setTrip({ away: body.away || null, message: body.message || "" }); setError(""); };
  const send = async (payload: unknown, question: string) => {
    if (!window.confirm(question)) return;
    setSending(true);
    try {
      const response = await fetch("/eagle/radar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = (await response.json()) as View;
      if (!response.ok) setError(body.error || "Travel failed"); else apply(body);
    } catch { setError("Travel failed"); }
    finally { setSending(false); }
  };
  const go = (r: Row) => send({ realm: r.realm, type: r.type },
    `${r.deadly ? "WARNING: this one will probably kill your party.\n\n" : ""}Go to ${r.name} on ${r.here ? "your server" : realmName(r.realm)}?` +
    (r.here ? "" : "\n\nThe whole party switches server. Monster hunt and TrackTrix pause until you come back; boss credit is reduced for a while after switching."));
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/eagle/radar");
        const body = (await response.json()) as View;
        if (!alive) return;
        if (!response.ok) { setError(body.error || "Radar unavailable"); return; }
        apply(body);
      } catch { if (alive) setError("Radar unavailable"); }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [open]);
  return (
    <div className="mt-2 rounded border border-amber-800/60 bg-[#07110f] p-2 text-xs text-emerald-100/80">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="font-mono text-[10px] uppercase text-amber-300">
        Boss radar · all servers {open ? "▾" : "▸"}
      </button>
      {open && <>
        {trip.message && <p className="mt-1 text-amber-200">{trip.message}</p>}
        {trip.away && <button type="button" disabled={sending} onClick={() => void send({ home: true }, `Return the whole party to ${realmName(trip.away!)}?`)}
          className="mt-1 rounded border border-emerald-600 bg-emerald-950 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-100">Back to {realmName(trip.away)}</button>}
        {error && <p className="mt-1 text-rose-300">{error}</p>}
        {!rows && !error && <p className="mt-1 text-emerald-100/50">Loading…</p>}
        {rows && !rows.length && <p className="mt-1 text-emerald-100/50">No bosses or rare monsters reported in the last 5 minutes.</p>}
        {rows && rows.length > 0 && <ul className="mt-1 max-h-56 overflow-y-auto">
          {rows.map((r, i) => <li key={`${r.realm}-${r.type}-${i}`} className="flex flex-wrap justify-between gap-x-2 border-t border-emerald-900/40 py-0.5">
            <span className={r.need ? "text-amber-100" : ""}>{r.name}{r.need ? ` · ${r.need.more} for +${r.need.amount} ${r.need.stat}` : ""}</span>
            <span className={r.here ? "text-emerald-300" : "text-emerald-100/55"}>
              {r.here ? "your server" : realmName(r.realm)}{r.pvp ? " ⚠" : ""} · {r.map} {r.x},{r.y}{r.hp ? ` · ${Math.round(r.hp / 1000).toLocaleString("en-US")}k HP` : ""} · {r.ageSeconds}s ago{r.deadly ? " · too strong" : ""}
              {!r.pvp && <button type="button" disabled={sending} onClick={() => void go(r)}
                className={`ml-2 rounded border px-1.5 font-mono text-[10px] uppercase ${r.deadly ? "border-rose-700 text-rose-300" : "border-amber-700 text-amber-200"}`}>Go</button>}
            </span>
          </li>)}
        </ul>}
        <p className="mt-1 text-emerald-100/40">Source: ALData (players sharing sightings). Highlighted entries still fill your Tracktrix. ⚠ = PvP server.</p>
      </>}
    </div>
  );
}
