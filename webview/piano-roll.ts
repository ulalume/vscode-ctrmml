import "./base.css";
import { computeMuteMasks } from "ctrmml-panels/audio/mute-masks";
import { endNoteIn } from "ctrmml-panels/audio/note-off";
import { instrumentData } from "ctrmml-panels/mml/instrument-data";
import { el } from "ctrmml-panels/ui/dom";
import { PianoRoll } from "ctrmml-panels/ui/piano-roll";
import type { SongTrackData } from "ctrmml-panels/mml/track-data";
import { debounce } from "ctrmml-panels/utils/debounce";
import { linesOf } from "ctrmml-panels/utils/lines";
import { cursorContext, scanTimeSignature, utf16Column } from "ctrmml-panels/wasm/lang-core";
import { request, song } from "./connection.ts";
import { startPage } from "./page.ts";
import { PlayPosition } from "./play-position.ts";
import { startSynth } from "./synth.ts";
import "./theme.css";

const COMPILE_MS = 200;
const CURSOR_MS = 80;
const CLICKED_NOTE_MS = 300;
const PSG_NOISE_TRACK = 9;

type PackedEvent = [
  tick: number,
  note: number,
  on_time: number,
  volume: number,
  transpose: number,
  instrument: number,
  line: number,
  col: number,
];
interface PackedTracks {
  ppqn: number;
  tracks: (Omit<SongTrackData["tracks"][number], "events"> & { events: PackedEvent[] })[];
}

const unpack = ({ ppqn, tracks }: PackedTracks): SongTrackData => ({
  ppqn,
  tracks: tracks.map((track) => ({
    ...track,
    events: track.events.map(
      ([tick, note, on_time, volume, transpose, instrument, line, col]) => ({
        tick,
        note,
        on_time,
        volume,
        transpose,
        instrument,
        line,
        col,
      })
    ),
  })),
});

/** The notes of the song, with the cursor of the editor and that of the player. */
void startPage(() => {
  const container = el("div", "col piano-roll-container");
  const roll = new PianoRoll(container);
  const footer = el("div", "row roll-footer", roll.legendEl);
  document.body.append(el("div", "col view", container, footer));

  /** The song in the roll. */
  let shown: string | null = null;
  let playing: string | null = null;
  let compileCalls = 0;
  let cursorCalls = 0;
  const position = new PlayPosition();

  async function compile(): Promise<void> {
    const call = ++compileCalls;
    const { uri, text } = song;
    if (!uri) return;
    roll.setStale(true);
    const result = await request<PackedTracks | { error: string }>("tracks", uri);
    if (call !== compileCalls) return;
    roll.setStale(false);
    if (!result || "error" in result) return roll.clearEditorTick();
    roll.setData(unpack(result), scanTimeSignature(text));
    shown = uri;
    applyMutes();
    await showCursor();
  }
  const compileSoon = debounce(COMPILE_MS, () => void compile());

  async function showCursor(): Promise<void> {
    const call = ++cursorCalls;
    const { uri, cursor } = song;
    if (!uri || shown !== uri) return roll.clearEditorTick();
    const found = await request<{ tick: number }>(
      "cursorTick",
      uri,
      cursor.line,
      cursor.character
    );
    if (call !== cursorCalls) return;
    if (found) roll.setEditorTick(found.tick, { autoScroll: !playing });
    else roll.clearEditorTick();
  }
  const showCursorSoon = debounce(CURSOR_MS, () => void showCursor());

  /** The channels of the tracks that the roll hides are silent. */
  let muted = "";
  function applyMutes(): void {
    const masks = [...computeMuteMasks(roll.getVisibleTracks())];
    const next = JSON.stringify(masks);
    if (next === muted) return;
    muted = next;
    void request("setMutes", masks);
  }
  roll.onMuteChange = applyMutes;

  const synth = startSynth();
  /** Shows the note in the editor and sounds it, unless it is a sample. */
  roll.onNoteClick = ({ trackId, line, col, midiNote, instrument }) => {
    const { text } = song;
    const character = utf16Column(linesOf(text)[line] ?? "", col);
    const end = { line, character: character + 1 };
    song.reveal({ line, character }, end, "text");
    const data = instrumentData(text, instrument);
    if (!data?.data) return;
    synth.allNotesOff();
    if (data.instrument_type === "fm") {
      synth.loadFmInstrument(data.data);
    } else {
      const context = trackId === PSG_NOISE_TRACK && cursorContext(text, line, character);
      synth.loadPsgEnvelope(data.data, context ? context.noise_mode : undefined);
    }
    synth.setMono(true);
    synth.noteOn(midiNote, 127);
    endNoteIn(synth, CLICKED_NOTE_MS, midiNote);
  };

  function frame(): void {
    if (!playing) return;
    if (playing === shown) roll.setPlaybackTick(position.tick, position.at(performance.now()));
    requestAnimationFrame(frame);
  }

  return {
    onSong() {
      roll.clearPlayback();
      if (shown) roll.setData({ ppqn: 24, tracks: [] });
      shown = null;
      void compile();
    },
    onText: compileSoon,
    onCursor: showCursorSoon,
    onServerStart: () => void compile(),
    onPlayback(uri, ticks) {
      const wasPlaying = playing;
      playing = ticks === null ? null : uri;
      if (ticks === null) {
        position.clear();
        return roll.clearPlayback();
      }
      if (uri !== wasPlaying) position.clear();
      position.report(performance.now(), ticks);
      if (!wasPlaying) requestAnimationFrame(frame);
    },
  };
});
