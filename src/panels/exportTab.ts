import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { askServer } from "../client";
import { exists } from "../server";
import type { ExportFormat, FromView, ToView } from "./messages";
import { answer, showPage, type Answers } from "./page";
import { commonFolder, isUnder, pathIn, smallDrive } from "./paths";

/** The names of the page and of the server for a format, and its file types. */
const FORMATS: Record<ExportFormat, { label: string; server: string; types: string[] }> = {
  vgm: { label: "VGM", server: "vgm", types: ["vgm"] },
  wav: { label: "WAV", server: "wav", types: ["wav"] },
  rom: { label: "Genesis ROM", server: "quickrom", types: ["bin", "gen", "md"] },
  mdslink: { label: "MDSLINK", server: "mdslink", types: ["bin"] },
};
const isLinked = (format: ExportFormat) => format === "rom" || format === "mdslink";
/** Whether songs are exported to a folder, else to a file. */
const usesFolder = (format: ExportFormat, songs: string[]) =>
  format === "mdslink" || (format !== "rom" && songs.length > 1);
/** The save dialog of a Linux desktop replaces files without a question. */
const doesSaveDialogAsk = process.platform !== "linux" || vscode.env.remoteName !== undefined;

const MDSLINK_FILES = ["mdsseq.bin", "mdspcm.bin", "mdsseq.inc", "mdsseq.h"];
/** The key of the files that the tab wrote. */
const WRITTEN = "export.written";
const REVEAL =
  { darwin: "Reveal in Finder", win32: "Reveal in File Explorer" }[process.platform as string] ??
  "Open Containing Folder";
/** The names that fit into the question before files are replaced. */
const MAX_NAMES = 10;

/** Changes within this time are told to the page at once. */
const CHANGE_DELAY_MS = 500;

/** The songs that were exported last in a format, and the URI they went to. */
interface LastExport {
  songs: string[];
  output: string;
}

type Result = { info: Record<string, number | boolean> } | { outputs: string[] } | { error: string };

const parentOf = (uri: vscode.Uri) => vscode.Uri.joinPath(uri, "..");
const withSmallDrive = (uri: vscode.Uri) => uri.with({ path: smallDrive(uri.path) });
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
    this.targets = targets.map(withSmallDrive);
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
      ([, uri]) => targets.length === 0 || targets.some((target) => isUnder(uri.path, target.path))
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
    const songs = [...found.map(withSmallDrive), ...others];
    this.songs = new Map(songs.map((uri) => [this.pathOf(uri), uri]));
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
    // The lines end with CRLF on Windows.
    return { error: this.shownError(result.error.replaceAll("\r", ""), songs) };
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

  /** Where the dialog starts: where the same songs went last. Other songs go
   * next to the .mml files, or if linked to the last folder. */
  private startOf(format: ExportFormat, songs: string[]): vscode.Uri {
    const last = this.state.get<LastExport>(`export.last.${format}`);
    const output = last && vscode.Uri.parse(last.output);
    if (output && String(last.songs) === String(songs)) return output;
    const uris = songs.map((song) => this.songs.get(song)!);
    const common = commonFolder(uris.map((uri) => uri.path));
    // `d:` without a slash is not the root of the drive.
    let folder = common === "/" ? parentOf(uris[0]) : uris[0].with({ path: `${common}/` });
    if (output && isLinked(format)) folder = format === "mdslink" ? output : parentOf(output);
    if (usesFolder(format, songs)) return folder;
    const name = songs.length > 1 ? "quickrom" : path.posix.parse(uris[0].path).name;
    return vscode.Uri.joinPath(folder, `${name}.${FORMATS[format].types[0]}`);
  }

  /** The file or the folder to export to. */
  private async chooseOutput(
    format: ExportFormat,
    songs: string[]
  ): Promise<vscode.Uri | undefined> {
    const { label, types } = FORMATS[format];
    const defaultUri = this.startOf(format, songs);
    if (!usesFolder(format, songs)) {
      const filters = { [label]: types };
      const title = `Export ${label}`;
      return vscode.window.showSaveDialog({ defaultUri, filters, title, saveLabel: "Export" });
    }
    const folders = await vscode.window.showOpenDialog({
      defaultUri,
      canSelectFiles: false,
      canSelectFolders: true,
      title: `Folder for the ${label} files`,
      openLabel: "Export",
    });
    return folders?.[0];
  }

  /** The files that an export writes. Songs keep their folders. */
  private filesOf(format: ExportFormat, songs: string[], output: vscode.Uri): vscode.Uri[] {
    if (!usesFolder(format, songs)) return [output];
    if (format === "mdslink") return MDSLINK_FILES.map((name) => vscode.Uri.joinPath(output, name));
    const paths = songs.map((song) => this.songs.get(song)!.path);
    const folder = commonFolder(paths);
    return paths.map((each) => {
      const file = pathIn(folder, each).replace(/\.[^./]*$/, `.${format}`);
      return vscode.Uri.joinPath(output, file);
    });
  }

  /** Asks before files are replaced that the tab did not write. */
  private async mayReplace(files: vscode.Uri[]): Promise<boolean> {
    const written = this.state.get<string[]>(WRITTEN, []);
    const others = files.filter((file) => !written.includes(file.toString()));
    const areThere = await Promise.all(others.map((file) => exists(file.fsPath)));
    const names = others.filter((_, index) => areThere[index]).map(shortPath);
    if (names.length === 0) return true;
    const isOne = names.length === 1;
    const shown = names.slice(0, MAX_NAMES);
    if (names.length > MAX_NAMES) shown.push(`and ${names.length - MAX_NAMES} more`);
    const message = isOne
      ? `${names[0]} already exists and will be replaced.`
      : `${names.length} files already exist and will be replaced.`;
    const options = { modal: true, detail: isOne ? undefined : shown.join("\n") };
    return (await vscode.window.showWarningMessage(message, options, "Replace")) === "Replace";
  }

  private async keepWritten(files: vscode.Uri[]): Promise<void> {
    const written = this.state.get<string[]>(WRITTEN, []);
    await this.state.update(WRITTEN, [...new Set([...written, ...files.map(String)])]);
  }

  private async exportSongs(format: ExportFormat, songs: string[]): Promise<void> {
    const { label } = FORMATS[format];
    const output = await this.chooseOutput(format, songs);
    if (!output) return;
    const files = this.filesOf(format, songs, output);
    const isFolder = usesFolder(format, songs);
    if ((isFolder || !doesSaveDialogAsk) && !(await this.mayReplace(files))) return;
    const last: LastExport = { songs, output: output.toString() };
    await this.state.update(`export.last.${format}`, last);
    try {
      const isDone = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Exporting ${label}`,
          cancellable: true,
        },
        (progress, token) =>
          isLinked(format)
            ? this.link(format, songs, output, token)
            : this.exportEach(format, songs, files, token, progress)
      );
      if (!isDone) return;
    } catch (error) {
      const [reason] = (error as Error).message.replace(/^\//, "").split("\n", 1);
      vscode.window.showErrorMessage(`${label} export failed: ${reason}`);
      return;
    }
    const what = !isLinked(format) && songs.length > 1 ? `${songs.length} ${label} files` : label;
    const place = isFolder ? shortFolder(output) : shortPath(output);
    const shown = files.find((file) => parentOf(file).path === output.path) ?? output;
    void showExported(`Exported ${what} to ${place}`, shown);
  }

  /** Whether the songs were exported, and the user did not cancel it. */
  private async exportEach(
    format: ExportFormat,
    songs: string[],
    files: vscode.Uri[],
    token: vscode.CancellationToken,
    progress: vscode.Progress<{ message?: string; increment?: number }>
  ): Promise<boolean> {
    for (const [index, song] of songs.entries()) {
      progress.report({ message: `${index + 1} / ${songs.length}` });
      await vscode.workspace.fs.createDirectory(parentOf(files[index]));
      const result = await this.ask("ctrmml.exportSongs", format, [song], files[index], token);
      if (token.isCancellationRequested) return false;
      expectDone(result);
      await this.keepWritten([files[index]]);
      progress.report({ increment: 100 / songs.length });
    }
    return true;
  }

  private async link(
    format: ExportFormat,
    songs: string[],
    output: vscode.Uri,
    token: vscode.CancellationToken
  ): Promise<boolean> {
    await this.save(songs);
    const result = await this.ask("ctrmml.exportSongs", format, songs, output, token);
    if (token.isCancellationRequested) return false;
    expectDone(result);
    await this.keepWritten(this.filesOf(format, songs, output));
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

/** Tells of an export, with a button that shows its file. */
async function showExported(message: string, file: vscode.Uri): Promise<void> {
  // The system of the user does not have the files of a remote workspace.
  const buttons = vscode.env.remoteName ? [] : [REVEAL];
  const pressed = await vscode.window.showInformationMessage(message, ...buttons);
  if (pressed) await vscode.commands.executeCommand("revealFileInOS", file);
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

/** The path of a folder, with a separator at its end. */
const shortFolder = (uri: vscode.Uri) =>
  shortPath(vscode.Uri.joinPath(uri, "_")).slice(0, -1) || "./";
