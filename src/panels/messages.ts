/** What the views and the extension tell each other. Lines and UTF-16 characters count from 0. */

export interface Position {
  line: number;
  character: number;
}

export interface Edit {
  start: Position;
  end: Position;
  text: string;
}

/** What of a revealed place lights up. */
export type Light = "lines" | "text" | false;

/** The songs to export, as paths in the tree of the Export tab. */
export interface ExportSongs {
  songs: string[];
  /** The songs to choose; null for those that are. */
  chosen: string[] | null;
  /** The song or folder to show. */
  root?: string;
}

export type ExportFormat = "vgm" | "wav" | "rom" | "mdslink";

export type ToView =
  | { type: "text"; uri: string; version: number; text: string }
  /** The song to show; null without one. */
  | { type: "show"; uri: string | null }
  /** `isMoved` is false if only an edit shifted it. */
  | { type: "cursor"; position: Position; isMoved: boolean }
  | { type: "closed"; uri: string }
  /** The answer to an edit, after the text it made. */
  | { type: "edited"; uri: string; isApplied: boolean }
  /** Opens the editor of the instrument at a line. */
  | { type: "editInstrument"; line: number }
  /** The song that plays and its tick; null once it stops. */
  | { type: "playback"; uri: string; ticks: number | null }
  /** WAV files came, went or changed. */
  | { type: "wavChanged" }
  | { type: "serverStarted" }
  | ({ type: "exportSongs" } & ExportSongs)
  /** Songs changed that may be in an export; null for all. */
  | { type: "exportStale"; paths: string[] | null }
  | { type: "answer"; id: number; value: unknown };

export type FromView =
  | { type: "ready" }
  /** Refused if the song is not at `version` any more. */
  | { type: "edit"; uri: string; version: number; edit: Edit; startsStep: boolean }
  | { type: "reveal"; uri: string; start: Position; end: Position; light: Light }
  | { type: "undo" | "redo"; uri: string }
  | { type: "request"; id: number; name: string; args: unknown[] };
