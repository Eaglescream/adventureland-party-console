import type { ABStrategy } from "./abtesting.ts";
import { appendFileSync } from "node:fs";

export interface AbtestingRunRecord {
  at: string;
  eventId: string;
  mode: string;
  teams: Record<string, string>;
  majorityTeam: string | null;
  majorityNames: string[];
  sabotageNames: string[];
  durationMs: number | null;
  perCharDeaths: Record<string, number>;
  tokensReceived: Record<string, number>;
  finalScore: Record<string, number> | null;
}

/** Write one compact JSON line per finished A/B Testing run. Never throws. */
export function recordAbtestingRun(
  strategy: ABStrategy | null,
  ports: {
    dataPath(): string;
    perCharDeaths(): Record<string, number>;
    tokensReceived(): Record<string, number>;
    finalScore(): Record<string, number> | null;
  },
): void {
  try {
    if (!strategy) return;
    const durationMs =
      strategy.resolvedAt != null ? strategy.resolvedAt - strategy.firstSeenAt : null;
    const record: AbtestingRunRecord = {
      at: new Date().toISOString(),
      eventId: strategy.eventId,
      mode: strategy.mode,
      teams: { ...strategy.teams },
      majorityTeam: strategy.majorityTeam,
      majorityNames: strategy.majorityNames.slice(),
      sabotageNames: strategy.sabotageNames.slice(),
      durationMs,
      perCharDeaths: ports.perCharDeaths(),
      tokensReceived: ports.tokensReceived(),
      finalScore: ports.finalScore(),
    };
    const line = JSON.stringify(record) + "\n";
    appendFileSync(ports.dataPath(), line, "utf8");
  } catch {
    // Telemetry must never crash the coordinator.
  }
}
