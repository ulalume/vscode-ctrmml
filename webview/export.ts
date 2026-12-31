import "./base.css";
import type { ExportSource, LinkInfo, SongInfo } from "ctrmml-panels/panels/export-source";
import { el, setVisible } from "ctrmml-panels/ui/dom";
import { createExportView, type ExportChoice } from "ctrmml-panels/ui/export-view";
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
    let isReady = false;
    let isExporting = false;

    const submit = el("button", "action-btn", "Export...");
    submit.addEventListener("click", () => void run());
    const actions = el("div", "row export-actions", submit);
    const note = el("div", "muted view-note", "No .mml files");
    const page = el("div", "export-page", actions);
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

    function onChange(next: ExportChoice, nextIsReady: boolean): void {
      choice = next;
      isReady = nextIsReady;
      update();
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
