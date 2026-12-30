import "./base.css";
import type { ExportSource, LinkInfo, SongInfo } from "shared/panels/export-source";
import { el, setVisible } from "shared/ui/dom";
import { createExportView, type ExportChoice } from "shared/ui/export-view";
import type { ExportSongs } from "../src/panels/messages.ts";
import { request } from "./connection.ts";
import { startPage } from "./page.ts";
import "./export.css";
import "./theme.css";

const source: ExportSource = {
  song: (path) => request<SongInfo>("songInfo", path),
  link: (format, paths) => request<LinkInfo>("linkInfo", format, paths),
};

/** The export of songs of the workspace. */
void startPage(
  () => {
    let view: ReturnType<typeof createExportView> | null = null;
    let choice: ExportChoice | null = null;
    /** The choice whose place is shown, as JSON. */
    let shown = "";
    let isReady = false;
    let isExporting = false;

    const place = el("span", "muted ellipsis export-place");
    const change = el("button", "instrument-btn export-change", "Change...");
    change.addEventListener("click", () => void showPlace("chooseOutput"));
    const submit = el("button", "action-btn", "Export");
    submit.addEventListener("click", () => void run());
    const actions = el("div", "row export-actions", submit);
    const output = el("div", "row export-output", el("span", "", "Output"), place, change);
    const note = el("div", "muted view-note", "No .mml files");
    const page = el("div", "export-page", output, actions);
    document.body.append(note, page);
    setVisible(note, false);
    setVisible(page, false);

    function update(): void {
      submit.disabled = !isReady || isExporting;
    }

    async function run(): Promise<void> {
      if (!choice) return;
      isExporting = true;
      update();
      await request("exportSongs", choice.format, choice.paths);
      isExporting = false;
      update();
    }

    /** Shows where the export goes. */
    async function showPlace(question: "output" | "chooseOutput"): Promise<void> {
      if (!choice) return;
      const { format, paths } = choice;
      const asked = shown;
      const text = await request<string>(question, format, paths);
      if (asked !== shown) return;
      place.textContent = text;
      place.title = text ?? "";
      setVisible(change, (format === "rom" || format === "mdslink") && paths.length > 0);
    }

    function onChange(next: ExportChoice, nextIsReady: boolean): void {
      choice = next;
      isReady = nextIsReady;
      update();
      const key = JSON.stringify(next);
      if (key === shown) return;
      shown = key;
      void showPlace("output");
    }

    function onExportSongs({ songs, chosen, root }: ExportSongs): void {
      const kept = chosen ?? choice?.paths.filter((path) => songs.includes(path)) ?? [];
      view?.close();
      view?.element.remove();
      view = songs.length > 0 ? createExportView({ songs, chosen: kept, root, source, onChange }) : null;
      if (view) page.prepend(view.element);
      setVisible(page, view !== null);
      setVisible(note, view === null);
    }

    return { onExportSongs, onExportStale: (paths) => view?.refresh(paths ?? undefined) };
  },
  { needsLangCore: false }
);
