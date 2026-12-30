/** Reports kept, about half a second of them. */
const KEPT = 48;
/** Without a report for this time, the position stands still. */
const REST_MS = 250;

/**
 * Where a song is between the reports of its tick, which come late and in
 * uneven steps: on the line that fits the last ones.
 */
export class PlayPosition {
  private times: number[] = [];
  private ticks: number[] = [];
  private shown = 0;

  report(time: number, tick: number): void {
    // Another start or a jump: the line begins anew.
    if (tick < (this.ticks.at(-1) ?? 0)) this.clear();
    this.times.push(time);
    this.ticks.push(tick);
    if (this.times.length > KEPT) {
      this.times.shift();
      this.ticks.shift();
    }
  }

  clear(): void {
    this.times = [];
    this.ticks = [];
    this.shown = 0;
  }

  /** The tick reported last. */
  get tick(): number {
    return this.ticks.at(-1) ?? 0;
  }

  /** The position in fractions of a tick; it does not go back. */
  at(time: number): number {
    const last = this.times.at(-1);
    if (last === undefined) return 0;
    const now = Math.min(time, last + REST_MS);
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const middle = mean(this.times);
    const spread = mean(this.times.map((t) => (t - middle) ** 2));
    const slope =
      spread && mean(this.times.map((t, i) => (t - middle) * this.ticks[i])) / spread;
    this.shown = Math.max(this.shown, mean(this.ticks) + slope * (now - middle));
    return this.shown;
  }
}
