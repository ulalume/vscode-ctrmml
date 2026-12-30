import type { Edit, Position } from "../src/panels/messages.ts";

interface Difference {
  from: number;
  to: number;
  text: string;
}

/** The one replacement that makes `after` of `before`. */
function difference(before: string, after: string): Difference {
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shorter - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  return {
    from: head,
    to: before.length - tail,
    text: after.slice(head, after.length - tail),
  };
}

/** Makes in `text` the change from `base` to `next`; null if both changed the same place. */
function merge(base: string, next: string, text: string): string | null {
  const theirs = difference(base, next);
  const ours = difference(base, text);
  const isBefore = theirs.to < ours.from;
  if (!isBefore && theirs.from <= ours.to) return null;
  const shift = isBefore ? 0 : text.length - base.length;
  return text.slice(0, theirs.from + shift) + theirs.text + text.slice(theirs.to + shift);
}

function positionAt(text: string, offset: number): Position {
  const above = text.slice(0, offset).split("\n");
  return { line: above.length - 1, character: above.at(-1)!.length };
}

interface Step {
  text: string;
  /** Whether undo stops before it. */
  startsStep: boolean;
}

export type SendEdit = (version: number, edit: Edit, startsStep: boolean) => void;

/**
 * The text of a song in an editor that answers later. Edits are in `text` at
 * once and go out one at a time; what is typed meanwhile is merged with them,
 * and wins where both changed the same place.
 */
export class SongMirror {
  /** What the editor has. */
  private confirmed = "";
  private version = -1;
  /** What it is to have next. */
  private queue: Step[] = [];
  private sent: { step: Step; version: number } | null = null;
  /** The text before the open step; null between steps. */
  private stepStart: string | null = null;
  private waiting: (() => void)[] = [];

  private readonly send: SendEdit;
  private readonly onChange: () => void;

  /** `onChange`: the text changed, but not by `write`. */
  constructor(send: SendEdit, onChange: () => void) {
    this.send = send;
    this.onChange = onChange;
  }

  get text(): string {
    return this.queue.at(-1)?.text ?? this.confirmed;
  }

  write(text: string): void {
    if (text === this.text) return;
    const startsStep = this.stepStart === null;
    this.stepStart ??= this.text;
    const last = this.queue.at(-1);
    if (last && last !== this.sent?.step && !startsStep) last.text = text;
    else this.queue.push({ text, startsStep });
    this.flush();
  }

  endStep(): void {
    this.stepStart = null;
  }

  /** Takes back the open step. */
  undoStep(): void {
    if (this.stepStart !== null) this.write(this.stepStart);
  }

  /** Resolves once the editor has the text. */
  settled(): Promise<void> {
    if (this.queue.length === 0 && !this.sent) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** The text the editor has now. */
  update(version: number, received: string): void {
    const text = received.replace(/\r\n?/g, "\n");
    const before = this.text;
    const isOwn = text === this.sent?.step.text;
    if (!isOwn && text !== this.confirmed) this.rebase(text);
    this.confirmed = text;
    this.version = version;
    if (this.text !== before) this.onChange();
  }

  /** The editor made the edit that was sent, or refused it. */
  answer(isApplied: boolean): void {
    const { sent } = this;
    this.sent = null;
    if (!sent) return;
    if (isApplied) {
      if (this.queue[0] === sent.step) this.queue.shift();
    } else if (sent.version === this.version) {
      // Nothing changed in between: the song cannot be edited.
      this.queue = [];
      this.stepStart = null;
      this.onChange();
    }
    this.flush();
  }

  private rebase(next: string): void {
    const merged = this.queue.map((step) => merge(this.confirmed, next, step.text));
    if (merged.includes(null)) {
      this.queue = [];
      this.stepStart = null;
      return;
    }
    this.queue.forEach((step, index) => (step.text = merged[index]!));
    if (this.stepStart === null) return;
    const isUnchanged = this.stepStart === this.confirmed;
    this.stepStart = isUnchanged ? next : merge(this.confirmed, next, this.stepStart);
  }

  private flush(): void {
    if (this.sent) return;
    for (let step; (step = this.queue[0]); this.queue.shift()) {
      if (step.text !== this.confirmed) return this.sendStep(step);
      if (step.startsStep && this.queue[1]) this.queue[1].startsStep = true;
      else if (step.startsStep) this.stepStart = null;
    }
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  private sendStep(step: Step): void {
    const { confirmed, version } = this;
    this.sent = { step, version };
    const { from, to, text } = difference(confirmed, step.text);
    const edit = { start: positionAt(confirmed, from), end: positionAt(confirmed, to), text };
    this.send(version, edit, step.startsStep);
  }
}
