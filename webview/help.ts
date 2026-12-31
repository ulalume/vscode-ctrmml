import "./base.css";
import { helpKeyAt } from "ctrmml-panels/panels/help-key";
import { el } from "ctrmml-panels/ui/dom";
import { createHelpPanel } from "ctrmml-panels/ui/help-panel";
import { song } from "./connection.ts";
import { startPage } from "./page.ts";
import "./theme.css";

/** The help for what is at the cursor. */
void startPage(() => {
  const intro = el("p", "", "Select a command to view its documentation.");
  const help = createHelpPanel({ intro: [intro] });
  document.body.append(help.container);
  const select = () => help.selectCommand(song.uri ? helpKeyAt(song.text, song.cursor) : null);
  return { onSong: select, onText: () => {}, onCursor: select };
});
