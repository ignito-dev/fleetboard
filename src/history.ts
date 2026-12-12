// Only the numbers needed to redraw trends are kept on disk.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { savePrivate } from "./store.ts";
import type { MachineSummary } from "./summary.ts";

export const SAMPLE_INTERVAL_MS = 15_000;
export const HISTORY_MINUTES = [15, 30, 60, 120, 240, 480, 720, 1440];
export const DEFAULT_HISTORY_MINUTES = 60;

type Reading = number | null;
type Sample = [time: number, cpu: Reading, memory: Reading, working: Reading];

function validSample(value: unknown): value is Sample {
  return Array.isArray(value) && value.length === 4 && Number.isSafeInteger(value[0]) &&
    value.slice(1).every(n => n === null || (Number.isFinite(n) && n >= 0));
}

// Older, manually configured machines can have position-based IDs. Reordering them
// must never attach another host's readings to their card.
export function historyKey(machine: { id: string; url: string }) {
  return createHash("sha256").update(JSON.stringify([machine.id, machine.url])).digest("hex");
}

export function readHistory(path: string) {
  const saved = new Map<string, History>();
  try {
    for (const [key, samples] of Object.entries(JSON.parse(readFileSync(path, "utf8")))) {
      if (Array.isArray(samples) && samples.every(validSample)) {
        saved.set(key, new History(samples));
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Could not read saved graph history.");
  }
  return saved;
}

export function saveHistory(path: string, fleet: { config: { id: string; url: string }; history: History }[]) {
  const samples = Object.fromEntries(fleet.map(({ config, history }) => [historyKey(config), history.samples]));
  savePrivate(path, samples, 0);
}

export class History {
  readonly samples: Sample[];

  constructor(samples: Sample[] = []) {
    this.samples = samples;
  }

  trim(now: number, minutes: number) {
    const cutoff = now - minutes * 60_000;
    while (this.samples.length && this.samples[0]![0] <= cutoff) this.samples.shift();
    while (this.samples.length && this.samples.at(-1)![0] > now) this.samples.pop();
  }

  record(summary: MachineSummary, now: number, minutes = DEFAULT_HISTORY_MINUTES) {
    this.trim(now, minutes);
    const live = summary.phase === "online";
    const sample: Sample = live
      ? [now, summary.load?.cpuPercent ?? null, summary.load?.memoryUsedPercent ?? null, summary.counts.working]
      : [now, null, null, null];
    const last = this.samples.at(-1);
    // Don't draw a continuous line across a hub shutdown or a sleeping computer.
    if (last && now - last[0] > 2 * SAMPLE_INTERVAL_MS) {
      this.samples.push([last[0] + SAMPLE_INTERVAL_MS, null, null, null]);
    } else if (last && minutes > 60 && this.samples.length > 1) {
      // Longer windows use about 240 points. Keep the latest reading in each
      // interval so an open display still gets a fresh endpoint every 15 seconds.
      const step = minutes * 60_000 / 240;
      const wasLive = last[3] !== null;
      if (wasLive === live && Math.floor(last[0] / step) === Math.floor(now / step)) {
        this.samples.pop();
      }
    }
    this.samples.push(sample);
  }

  get series() {
    return {
      t: this.samples.map(s => s[0]),
      cpu: this.samples.map(s => s[1]),
      memory: this.samples.map(s => s[2]),
      working: this.samples.map(s => s[3]),
    };
  }
}
