import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { askServer } from "../client";
import { exists } from "../server";
import type { ExportFormat, FromView, ToView } from "./messages";
import { answer, showPage, type Answers } from "./page";

/** The names of the page and of the server for a format. */
const FORMATS: Record<ExportFormat, { label: string; server: string }> = {
  vgm: { label: "VGM", server: "vgm" },
  wav: { label: "WAV", server: "wav" },
  rom: { label: "Genesis ROM", server: "quickrom" },
  mdslink: { label: "MDSLINK", server: "mdslink" },
};
const isLinked = (format: ExportFormat) => format === "rom" || format === "mdslink";

/** Changes within this time are told to the page at once. */
const CHANGE_DELAY_MS = 500;

type Result = { info: Record<string, number | boolean> } | { outputs: string[] } | { error: string };

const isUnder = (uri: vscode.Uri, folder: vscode.Uri) =>
  uri.path === folder.path || uri.path.startsWith(`${folder.path.replace(/\/$/, "")}/`);
const camelCase = (key: string) => key.replace(/_(\w)/g, (_, letter) => letter.toUpperCase());

/** The tab that exports songs of the workspace. */
export class ExportTab implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  /** The songs by their paths in the tree. */
  private songs = new Map<string, vscode.Uri>();
  /** The songs and folders that the tab was opened for last. */
  private targets: vscode.Uri[] = [];
  /** What the page is told once it is in sight. */
  private readonly stale = new Set<string>();
  private isAllStale = false;
  private isListStale = false;
  private timer: NodeJS.Timeout | undefined;
  private readonly subscriptions: vscode.Disposable[] = [];
  /** The questions that the page may ask. */
  readonly answers: Answers;

  constructor(
    private readonly root: vscode.Uri,
    private readonly state: vscode.Memento
  ) {
    this.answers = {
      songInfo: (song: string) => this.info("vgm", [song]),
      linkInfo: (format: ExportFormat, songs: string[]) => this.info(format, songs),
      output: async (format: ExportFormat, songs: string[]) => this.outputText(format, songs),
      chooseOutput: (format: ExportFormat, songs: string[]) => this.chooseOutput(format, songs),
      exportSongs: (format: ExportFormat, songs: string[]) => this.exportSongs(format, songs),
    };
  }

  dispose(): void {
    this.panel?.dispose();
  }

  /** Chooses `targets`, songs and folders. Without any, the choice of an open
   * tab stays, and a new one starts with all songs. */
  async open(targets: vscode.Uri[]): Promise<void> {
    if (this.panel && targets.length === 0) return this.panel.reveal();
    this.targets = targets;
    await this.listSongs();
    if (this.panel) {
      this.panel.reveal();
      this.sendSongs();
    } else {
      this.panel = this.createPanel();
    }
  }

  /** The language server runs: it measures what it could not before. */
  onServerStart(): void {
    if (this.panel) this.onChange(() => (this.isAllStale = true));
  }

  private createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      "ctrmml.export",
      "Export",
      vscode.ViewColumn.Active,
      { retainContextWhenHidden: true }
    );
    panel.webview.onDidReceiveMessage((message: FromView) => {
      if (message.type === "ready") this.sendSongs();
      else if (message.type === "request") void answer(panel.webview, this.answers, message);
    });
    showPage(panel.webview, this.root, "export");

    const { workspace } = vscode;
    const songFiles = workspace.createFileSystemWatcher("**/*.[mM][mM][lL]");
    const samples = workspace.createFileSystemWatcher("**/*.[wW][aA][vV]");
    const onSong = (uri: vscode.Uri) => this.onChange(() => this.stale.add(this.pathOf(uri)));
    const onList = () => this.onChange(() => (this.isListStale = true));
    const onSample = () => this.onChange(() => (this.isAllStale = true));
    this.subscriptions.push(
      songFiles,
      samples,
      songFiles.onDidChange(onSong),
      songFiles.onDidCreate(onList),
      songFiles.onDidDelete(onList),
      samples.onDidChange(onSample),
      samples.onDidCreate(onSample),
      samples.onDidDelete(onSample),
      workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (document.languageId === "ctrmml" && contentChanges.length > 0) onSong(document.uri);
      }),
      workspace.onDidChangeWorkspaceFolders(onList),
      panel.onDidChangeViewState(() => this.sendChanges())
    );
    panel.onDidDispose(() => {
      this.panel = undefined;
      clearTimeout(this.timer);
      vscode.Disposable.from(...this.subscriptions.splice(0)).dispose();
    });
    return panel;
  }

  private onChange(note: () => void): void {
    note();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sendChanges(), CHANGE_DELAY_MS);
  }

  private async sendChanges(): Promise<void> {
    if (!this.panel?.visible) return;
    if (this.isListStale) {
      this.isListStale = false;
      await this.listSongs();
      this.send({ type: "exportSongs", songs: [...this.songs.keys()], chosen: null });
    }
    const paths = [...this.stale].filter((song) => this.songs.has(song));
    if (this.isAllStale || paths.length > 0) {
      this.send({ type: "exportStale", paths: this.isAllStale ? null : paths });
    }
    this.isAllStale = false;
    this.stale.clear();
  }

  private send(message: ToView): void {
    void this.panel?.webview.postMessage(message);
  }

  private sendSongs(): void {
    const { targets } = this;
    const songs = [...this.songs];
    const chosen = songs.filter(
      ([, uri]) => targets.length === 0 || targets.some((target) => isUnder(uri, target))
    );
    this.send({
      type: "exportSongs",
      songs: songs.map(([song]) => song),
      chosen: chosen.map(([song]) => song),
      root: targets[0] && this.pathOf(targets[0]),
    });
  }

  /** The songs of the workspace, and those of the targets that are not in it. */
  private async listSongs(): Promise<void> {
    const found = await vscode.workspace.findFiles("**/*.[mM][mM][lL]", "**/node_modules/**");
    const others: vscode.Uri[] = [];
    for (const uri of this.targets) {
      if (/\.mml$/i.test(uri.path) && (await exists(uri.fsPath))) others.push(uri);
    }
    this.songs = new Map([...found, ...others].map((uri) => [this.pathOf(uri), uri]));
  }

  /** The path of a song or a folder in the tree. */
  private pathOf(uri: vscode.Uri): string {
    const { workspaceFolders } = vscode.workspace;
    if (!workspaceFolders) return `/${path.posix.basename(uri.path)}`;
    return `/${vscode.workspace.asRelativePath(uri).replace(/^\//, "")}`;
  }

  /** Null without an answer of the server. */
  private async ask(
    command: string,
    format: ExportFormat,
    songs: string[],
    output?: vscode.Uri,
    token?: vscode.CancellationToken
  ): Promise<Result | null> {
    const uris = songs.map((song) => this.songs.get(song)!.toString());
    const args = [FORMATS[format].server, uris, ...(output ? [output.toString()] : [])];
    const result = (await askServer(command, args, token)) as Result | null;
    if (!result || !("error" in result)) return result;
    return { error: this.shownError(result.error, songs) };
  }

  private async info(format: ExportFormat, songs: string[]): Promise<unknown> {
    const result = await this.ask("ctrmml.exportInfo", format, songs);
    if (!result || !("info" in result)) return result;
    return Object.fromEntries(
      Object.entries(result.info).map(([key, value]) => [camelCase(key), value])
    );
  }

  /** Starts an error with the path of its song in the tree, if it is known. */
  private shownError(error: string, songs: string[]): string {
    for (const song of songs) {
      const start = `${this.songs.get(song)!.fsPath}:`;
      // The case of a drive letter may differ.
      if (error.slice(0, start.length).toLowerCase() === start.toLowerCase()) {
        return song + error.slice(start.length - 1);
      }
    }
    if (songs.length > 1) return error;
    return `${songs[0]}${error.startsWith(":") ? "" : ": "}${error}`;
  }

  /** Where linked songs go: a file for a ROM, else a folder. */
  private output(format: ExportFormat, songs: string[]): vscode.Uri {
    const kept = this.state.get<string>(`export.${format}`);
    if (kept) return vscode.Uri.parse(kept);
    const uris = songs.map((song) => this.songs.get(song)!);
    let folder = vscode.Uri.joinPath(uris[0], "..");
    while (!uris.every((uri) => isUnder(uri, folder))) folder = vscode.Uri.joinPath(folder, "..");
    if (format === "mdslink") return folder;
    const { name } = path.posix.parse(uris[0].path);
    return vscode.Uri.joinPath(folder, uris.length > 1 ? "quickrom.bin" : `${name}.bin`);
  }

  private outputText(format: ExportFormat, songs: string[]): string {
    if (songs.length === 0) return "";
    if (!isLinked(format)) return songs.length > 1 ? "Next to each song" : "Next to the song";
    const output = this.output(format, songs);
    if (format === "rom") return shortPath(output);
    return shortPath(vscode.Uri.joinPath(output, "mdsseq.bin")).slice(0, -"mdsseq.bin".length) || "./";
  }

  private async chooseOutput(format: ExportFormat, songs: string[]): Promise<string> {
    const defaultUri = this.output(format, songs);
    const chosen =
      format === "rom"
        ? await vscode.window.showSaveDialog({
            defaultUri,
            filters: { "Genesis ROM": ["bin", "gen", "md"] },
            title: "Genesis ROM",
            saveLabel: "Choose",
          })
        : (
            await vscode.window.showOpenDialog({
              defaultUri,
              canSelectFiles: false,
              canSelectFolders: true,
              title: "Folder for the MDSLINK files",
              openLabel: "Choose",
            })
          )?.[0];
    if (chosen) await this.state.update(`export.${format}`, chosen.toString());
    return this.outputText(format, songs);
  }

  private async exportSongs(format: ExportFormat, songs: string[]): Promise<void> {
    const { label } = FORMATS[format];
    const run = isLinked(format) ? this.link : this.exportEach;
    try {
      const isDone = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Exporting ${label}`,
          cancellable: true,
        },
        (progress, token) => run.call(this, format, songs, token, progress)
      );
      if (!isDone) return;
    } catch (error) {
      const [reason] = (error as Error).message.replace(/^\//, "").split("\n", 1);
      vscode.window.showErrorMessage(`${label} export failed: ${reason}`);
      return;
    }
    const files = `${songs.length} ${label} file${songs.length > 1 ? "s" : ""}`;
    const linked = `${label} to ${this.outputText(format, songs)}`;
    vscode.window.showInformationMessage(`Exported ${isLinked(format) ? linked : files}`);
  }

  /** Whether the songs were exported, and the user did not cancel it. */
  private async exportEach(
    format: ExportFormat,
    songs: string[],
    token: vscode.CancellationToken,
    progress: vscode.Progress<{ message?: string; increment?: number }>
  ): Promise<boolean> {
    for (const [index, song] of songs.entries()) {
      progress.report({ message: `${index + 1} / ${songs.length}` });
      const result = await this.ask("ctrmml.exportSongs", format, [song], undefined, token);
      if (token.isCancellationRequested) return false;
      expectDone(result);
      progress.report({ increment: 100 / songs.length });
    }
    return true;
  }

  private async link(
    format: ExportFormat,
    songs: string[],
    token: vscode.CancellationToken
  ): Promise<boolean> {
    await this.save(songs);
    const output = this.output(format, songs);
    const result = await this.ask("ctrmml.exportSongs", format, songs, output, token);
    if (token.isCancellationRequested) return false;
    expectDone(result);
    return true;
  }

  /** The linkers read files. */
  private async save(songs: string[]): Promise<void> {
    for (const song of songs) {
      const uri = this.songs.get(song)!.toString();
      const document = vscode.workspace.textDocuments.find((each) => each.uri.toString() === uri);
      if (document?.isDirty && !(await document.save())) {
        throw new Error(`${song} could not be saved`);
      }
    }
  }
}

function expectDone(result: Result | null): void {
  if (!result) throw new Error("the language server does not answer");
  if ("error" in result) throw new Error(result.error);
}

/** A path in the workspace, or one from the home folder. */
function shortPath(uri: vscode.Uri): string {
  const shown = vscode.workspace.asRelativePath(uri);
  const home = os.homedir() + path.sep;
  return shown.startsWith(home) ? `~${path.sep}${shown.slice(home.length)}` : shown;
}
