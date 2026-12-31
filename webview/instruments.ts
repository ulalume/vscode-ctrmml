import "./base.css";
import { createInstrumentsPanel } from "ctrmml-panels/panels/instruments-panel";
import type { FmPatchFile, SongHost } from "ctrmml-panels/panels/song-host";
import { el, setVisible } from "ctrmml-panels/ui/dom";
import { request, song } from "./connection.ts";
import { startPage } from "./page.ts";
import { startSynth } from "./synth.ts";
import { applyEdits } from "./text-edits.ts";
import "./theme.css";

/** The song of the editor beside the page. */
const host: SongHost = {
  document: () => song.mirror,
  text: () => song.text,
  cursor: () => (song.uri ? song.cursor : null),
  isReadOnly: () => false,
  edit(edits) {
    const { mirror } = song;
    mirror?.write(applyEdits(mirror.text, edits));
  },
  endStep: () => song.mirror?.endStep(),
  undo: () => song.mirror?.undoStep(),
  reveal: (start, end, isLit) =>
    song.reveal({ line: start, character: 0 }, { line: end, character: 0 }, isLit && "lines"),
  readFile: (path) => request<ArrayBuffer>("readFile", song.uri, path),
  listPatches: async () => (await request<FmPatchFile[]>("listPatches", song.uri)) ?? [],
  listWavs: async () => (await request<string[]>("listWavs", song.uri)) ?? [],
  savePatch: ({ start_line: line, instrument_number: number }, name) =>
    void request("savePatch", song.uri, line, number, name),
  playPcm: ({ start_line: line }) => void request("playPcm", song.uri, line),
};

void startPage(() => {
  const panel = createInstrumentsPanel(host, { synth: startSynth() });
  const note = el("div", "muted view-note", "Open an .mml file");
  const content = el("div", "view-content", note, panel.container);
  document.body.append(el("div", "col view", content, panel.keyboard.container));
  return {
    onSong() {
      setVisible(note, !song.uri);
      setVisible(panel.container, !!song.uri);
      panel.onFile();
    },
    onText: panel.onEdit,
    onCursor: panel.onCursor,
    onEditInstrument: panel.editInstrument,
    onWavChange: () => panel.onFileChange(() => true),
  };
});
