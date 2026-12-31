import "./base.css";
import { licenseEdits, readLicense } from "ctrmml-panels/mml/license-meta";
import { el, setVisible } from "ctrmml-panels/ui/dom";
import { createLicenseEditorPanel } from "ctrmml-panels/ui/license-editor-panel";
import { song } from "./connection.ts";
import { startPage } from "./page.ts";
import { applyEdits } from "./text-edits.ts";
import "./theme.css";

/** The license of the song. */
void startPage(() => {
  const license = createLicenseEditorPanel();
  const note = el("div", "muted view-note", "Open an .mml file");
  document.body.append(note, license.container);
  license.onWrite = (info) => {
    const { mirror } = song;
    if (!mirror) return;
    mirror.endStep();
    mirror.write(applyEdits(mirror.text, licenseEdits(mirror.text, info)));
    mirror.endStep();
  };
  const load = () => {
    setVisible(note, !song.uri);
    setVisible(license.container, !!song.uri);
    if (song.uri) license.load(readLicense(song.text));
  };
  return { onSong: load, onText: load };
});
