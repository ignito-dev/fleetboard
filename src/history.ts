// A short rolling record per machine so a display can draw trends. Held in memory only:
// it starts empty on each hub start.

import type { MachineSummary } from "./summary.ts";

export const SAMPLE_INTERVAL_MS = 15_000;
const WINDOW_MS = 60 * 60_000;
const MAX_SAMPLES = WINDOW_MS / SAMPLE_INTERVAL_MS;

/** Parallel arrays, oldest first. A null means the machine was not answering then. */
export interface HistorySeries {
  readonly t: number[];
  readonly cpu: Array<number | null>;
  readonly memory: Array<number | null>;
  readonly working: Array<number | null>;
}

export class History {
  readonly #series: HistorySeries = { t: [], cpu: [], memory: [], working: [] };

  record(summary: MachineSummary, now: number): void {
    const live = summary.phase === "online";
    const { t, cpu, memory, working } = this.#series;
    t.push(now);
    cpu.push(live ? (summary.load?.cpuPercent ?? null) : null);
    memory.push(live ? (summary.load?.memoryUsedPercent ?? null) : null);
    working.push(live ? summary.counts.working : null);
    if (t.length > MAX_SAMPLES) {
      for (const column of [t, cpu, memory, working]) column.shift();
    }
  }

  get series(): HistorySeries {
    return this.#series;
  }
}
