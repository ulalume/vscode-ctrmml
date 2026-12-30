import * as vscode from "vscode";
import type { FromView, ToView } from "./messages";

const LIGHT_MS = 1600;
/** The cursor of a tab that comes back is at the start until it is put back. */
const CURSOR_DELAY_MS = 20;

/** The old text of a comparison is not a file. */
const isSong = ({ document }: vscode.TextEditor) =>
  document.languageId === "ctrmml" && (document.uri.scheme === "file" || document.isUntitled);
const editorOf = (uri: string) =>
  vscode.window.visibleTextEditors.find(({ document }) => document.uri.toString() === uri);

/** Shows a song where it is open, also behind another tab. */
function showSong(uri: string, preserveFocus: boolean): Thenable<vscode.TextEditor> {
  const { tabGroups, showTextDocument } = vscode.window;
  const group = tabGroups.all.find(({ tabs }) =>
    tabs.some(({ input }) => input instanceof vscode.TabInputText && input.uri.toString() === uri)
  );
  const viewColumn = editorOf(uri)?.viewColumn ?? group?.viewColumn;
  return showTextDocument(vscode.Uri.parse(uri), { viewColumn, preserveFocus });
}

/** Where an offset is after changes, which come from the last to the first. */
function shifted(
  offset: number,
  changes: readonly vscode.TextDocumentContentChangeEvent[]
): number {
  for (const { rangeOffset, rangeLength, text } of changes) {
    if (rangeOffset + rangeLength <= offset) offset += text.length - rangeLength;
    else if (rangeOffset < offset) offset = rangeOffset + text.length;
  }
  return offset;
}

type EditMessage = Extract<FromView, { type: "edit" }>;
type RevealMessage = Extract<FromView, { type: "reveal" }>;

const createLight = (isWholeLine: boolean) =>
  vscode.window.createTextEditorDecorationType({
    isWholeLine,
    backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
  });

/** The song the views show: the one that had the focus last, as long as it is open. */
export class SongFollower implements vscode.Disposable {
  private song: vscode.TextDocument | undefined;
  /** The songs that were shown, whose texts the views keep. */
  private readonly known = new Set<vscode.TextDocument>();
  private readonly lights = { lines: createLight(true), text: createLight(false) };
  private unlight = () => {};
  /** The offset of its cursor, as long as only edits move it. */
  private offset = -1;
  private isMoved = false;
  private cursorTimer: NodeJS.Timeout | undefined;
  /** The song that could not be edited last. */
  private refused: vscode.TextDocument | undefined;
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly send: (message: ToView) => void) {
    const { window, workspace } = vscode;
    this.subscriptions = [
      this.lights.lines,
      this.lights.text,
      window.onDidChangeActiveTextEditor((editor) => this.follow(editor)),
      window.onDidChangeTextEditorSelection(({ textEditor, kind }) => {
        // Edits, but also jumps, have no kind.
        if (textEditor === window.activeTextEditor) this.follow(textEditor, kind !== undefined);
      }),
      workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (!this.known.has(document) || contentChanges.length === 0) return;
        if (document === this.song) this.offset = shifted(this.offset, contentChanges);
        send(textOf(document));
      }),
      workspace.onDidCloseTextDocument((document) => this.forget(document)),
    ];
    this.follow(window.activeTextEditor);
    if (!this.song) this.follow(window.visibleTextEditors.find(isSong));
  }

  dispose(): void {
    clearTimeout(this.cursorTimer);
    this.unlight();
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  get uri(): vscode.Uri | undefined {
    return this.song?.uri;
  }

  /** Tells a view that has just opened. */
  greet(send: (message: ToView) => void): void {
    for (const document of this.known) send(textOf(document));
    send({ type: "show", uri: this.song?.uri.toString() ?? null });
    const editor = this.song && editorOf(this.song.uri.toString());
    if (editor) send(cursorOf(editor, true));
  }

  private follow(editor: vscode.TextEditor | undefined, isMoved = false): void {
    if (!editor || !isSong(editor)) return;
    if (this.song !== editor.document) {
      this.song = editor.document;
      this.offset = -1;
      if (!this.known.has(this.song)) this.send(textOf(this.song));
      this.known.add(this.song);
      this.send({ type: "show", uri: this.song.uri.toString() });
    }
    const offset = this.song.offsetAt(editor.selection.active);
    this.isMoved ||= isMoved || offset !== this.offset;
    this.offset = offset;
    clearTimeout(this.cursorTimer);
    this.cursorTimer = setTimeout(() => {
      this.send(cursorOf(editor, this.isMoved));
      this.isMoved = false;
    }, CURSOR_DELAY_MS);
  }

  private forget(document: vscode.TextDocument): void {
    if (!this.known.delete(document)) return;
    if (document === this.song) {
      clearTimeout(this.cursorTimer);
      this.song = undefined;
      this.send({ type: "show", uri: null });
    }
    this.send({ type: "closed", uri: document.uri.toString() });
  }

  async edit({ uri, version, edit, startsStep }: EditMessage): Promise<boolean> {
    const document = [...this.known].find((each) => each.uri.toString() === uri);
    if (document?.version !== version) return false;
    const { start, end, text } = edit;
    const range = new vscode.Range(start.line, start.character, end.line, end.character);
    const editor = editorOf(uri);
    let isApplied: boolean;
    if (editor) {
      isApplied = await editor.edit((builder) => builder.replace(range, text), {
        undoStopBefore: startsStep,
        undoStopAfter: false,
      });
    } else {
      const change = new vscode.WorkspaceEdit();
      change.replace(document.uri, range, text);
      isApplied = await vscode.workspace.applyEdit(change);
    }
    // VS Code also reports an edit of a read-only editor as applied.
    const isChanged = document.version !== version;
    if (!isChanged && this.refused !== document) {
      const name = vscode.workspace.asRelativePath(document.uri);
      vscode.window.showWarningMessage(`Cannot edit ${name}. It may be read-only.`);
    }
    this.refused = isChanged ? undefined : document;
    return isApplied && isChanged;
  }

  /** Brings a place into view, and lights it up for a moment. */
  async reveal({ uri, start, end, light }: RevealMessage): Promise<void> {
    const editor = editorOf(uri) ?? (light ? await showSong(uri, true) : undefined);
    if (!editor) return;
    const range = new vscode.Range(start.line, start.character, end.line, end.character);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    if (!light) return;
    this.unlight();
    editor.setDecorations(this.lights[light], [range]);
    const timer = setTimeout(() => this.unlight(), LIGHT_MS);
    this.unlight = () => {
      clearTimeout(timer);
      editor.setDecorations(this.lights[light], []);
    };
  }

  /** Undo works on what has the focus, so the editor has it for the time. */
  async undo(command: "undo" | "redo", uri: string, view: string): Promise<void> {
    await showSong(uri, false);
    await vscode.commands.executeCommand(command);
    await vscode.commands.executeCommand(`${view}.focus`);
  }
}

const textOf = (document: vscode.TextDocument): ToView => ({
  type: "text",
  uri: document.uri.toString(),
  version: document.version,
  text: document.getText(),
});

const cursorOf = ({ selection }: vscode.TextEditor, isMoved: boolean): ToView => ({
  type: "cursor",
  position: { line: selection.active.line, character: selection.active.character },
  isMoved,
});
