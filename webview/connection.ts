import type { ExportSongs, FromView, Light, Position, ToView } from "../src/panels/messages.ts";
import { SongMirror } from "./song-mirror.ts";

declare function acquireVsCodeApi(): { postMessage(message: FromView): void };
const vscode = acquireVsCodeApi();

/** What a page hears of the song beside it. */
export interface SongEvents {
  /** Another song is shown, or none. */
  onSong?(): void;
  /** The text changed, but not by an edit of the page. */
  onText?(): void;
  /** `isMoved` is false if only an edit shifted it. */
  onCursor?(isMoved: boolean): void;
  onEditInstrument?(line: number): void;
  onPlayback?(uri: string, ticks: number | null): void;
  onWavChange?(): void;
  onServerStart?(): void;
  onExportSongs?(message: ExportSongs): void;
  /** Songs of the Export tab changed; null for all. */
  onExportStale?(paths: string[] | null): void;
}

const mirrors = new Map<string, SongMirror>();
const answers = new Map<number, (value: any) => void>();
let requestCount = 0;
let events: SongEvents | null = null;
let uri: string | null = null;
let position: Position = { line: 0, character: 0 };

/** The song that is shown. */
export const song = {
  get uri(): string | null {
    return uri;
  },
  get mirror(): SongMirror | null {
    return (uri && mirrors.get(uri)) || null;
  },
  get text(): string {
    return song.mirror?.text ?? "";
  },
  get cursor(): Position {
    return position;
  },
  /** Brings a place into view, and lights it or its lines up for a moment. */
  reveal(start: Position, end: Position, light: Light): void {
    if (uri) vscode.postMessage({ type: "reveal", uri, start, end, light });
  },
};

/** Asks the extension, which knows the edits so far; null if it cannot answer. */
export async function request<T>(name: string, ...args: unknown[]): Promise<T | null> {
  await song.mirror?.settled();
  const id = ++requestCount;
  vscode.postMessage({ type: "request", id, name, args });
  return new Promise((resolve) => answers.set(id, resolve));
}

function mirrorOf(of: string): SongMirror {
  let mirror = mirrors.get(of);
  if (!mirror) {
    mirror = new SongMirror(
      (version, edit, startsStep) =>
        vscode.postMessage({ type: "edit", uri: of, version, edit, startsStep }),
      () => {
        if (of === uri) events?.onText?.();
      }
    );
    mirrors.set(of, mirror);
  }
  return mirror;
}

/** Runs undo or redo in the editor of the song. */
async function runInEditor(type: "undo" | "redo"): Promise<void> {
  const { mirror } = song;
  if (!uri || !mirror) return;
  mirror.endStep();
  await mirror.settled();
  vscode.postMessage({ type, uri });
}

function receive(message: ToView): void {
  switch (message.type) {
    case "text":
      return mirrorOf(message.uri).update(message.version, message.text);
    case "show":
      if (message.uri === uri) return;
      uri = message.uri;
      position = { line: 0, character: 0 };
      return events?.onSong?.();
    case "cursor":
      position = message.position;
      return events?.onCursor?.(message.isMoved);
    case "closed":
      mirrors.delete(message.uri);
      return;
    case "edited":
      return mirrors.get(message.uri)?.answer(message.isApplied);
    case "editInstrument":
      return events?.onEditInstrument?.(message.line);
    case "playback":
      return events?.onPlayback?.(message.uri, message.ticks);
    case "wavChanged":
      return events?.onWavChange?.();
    case "serverStarted":
      return events?.onServerStart?.();
    case "exportSongs":
      return events?.onExportSongs?.(message);
    case "exportStale":
      return events?.onExportStale?.(message.paths);
    case "answer":
      answers.get(message.id)?.(message.value);
      answers.delete(message.id);
  }
}

/** Starts the messages, once the page can show them. */
export function connect(handlers: SongEvents, isTyping: () => boolean): void {
  events = handlers;
  window.addEventListener("message", ({ data }: MessageEvent<ToView>) => receive(data));
  document.addEventListener("keydown", (event) => {
    const { key, shiftKey, altKey, metaKey, ctrlKey } = event;
    if (!(metaKey || ctrlKey) || altKey || isTyping()) return;
    const isUndo = key.toLowerCase() === "z";
    if (!isUndo && !(key === "y" && ctrlKey)) return;
    event.preventDefault();
    void runInEditor(isUndo && !shiftKey ? "undo" : "redo");
  });
  handlers.onSong?.();
  vscode.postMessage({ type: "ready" });
}
