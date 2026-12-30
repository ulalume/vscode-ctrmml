import * as vscode from "vscode";
import type { FromView, ToView } from "./messages";

const LIGHT_MS = 1600;

const isSong = ({ document }: vscode.TextEditor) => document.languageId === "ctrmml";
const editorOf = (uri: string) =>
  vscode.window.visibleTextEditors.find(({ document }) => document.uri.toString() === uri);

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
  private lightTimer: NodeJS.Timeout | undefined;
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly send: (message: ToView) => void) {
    const { window, workspace } = vscode;
    this.subscriptions = [
      this.lights.lines,
      this.lights.text,
      window.onDidChangeActiveTextEditor((editor) => this.follow(editor)),
      window.onDidChangeTextEditorSelection(({ textEditor }) => {
        if (textEditor === window.activeTextEditor) this.follow(textEditor);
      }),
      workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (this.known.has(document) && contentChanges.length > 0) send(textOf(document));
      }),
      workspace.onDidCloseTextDocument((document) => this.forget(document)),
    ];
    this.follow(window.activeTextEditor);
    if (!this.song) this.follow(window.visibleTextEditors.find(isSong));
  }

  dispose(): void {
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
    if (editor) send(cursorOf(editor));
  }

  private follow(editor: vscode.TextEditor | undefined): void {
    if (!editor || !isSong(editor)) return;
    if (this.song !== editor.document) {
      this.song = editor.document;
      if (!this.known.has(this.song)) this.send(textOf(this.song));
      this.known.add(this.song);
      this.send({ type: "show", uri: this.song.uri.toString() });
    }
    this.send(cursorOf(editor));
  }

  private forget(document: vscode.TextDocument): void {
    if (!this.known.delete(document)) return;
    if (document === this.song) {
      this.song = undefined;
      this.send({ type: "show", uri: null });
    }
    this.send({ type: "closed", uri: document.uri.toString() });
  }

  async edit({ uri, version, edit, startsStep }: EditMessage): Promise<boolean> {
    const { start, end, text } = edit;
    const range = new vscode.Range(start.line, start.character, end.line, end.character);
    const editor = editorOf(uri);
    if (editor) {
      if (editor.document.version !== version) return false;
      return editor.edit((builder) => builder.replace(range, text), {
        undoStopBefore: startsStep,
        undoStopAfter: false,
      });
    }
    const document = [...this.known].find((each) => each.uri.toString() === uri);
    if (document?.version !== version) return false;
    const change = new vscode.WorkspaceEdit();
    change.replace(document.uri, range, text);
    return vscode.workspace.applyEdit(change);
  }

  /** Brings a place into view, and lights it up for a moment. */
  reveal({ uri, start, end, light }: RevealMessage): void {
    const editor = editorOf(uri);
    if (!editor) return;
    const range = new vscode.Range(start.line, start.character, end.line, end.character);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    if (!light) return;
    editor.setDecorations(this.lights[light], [range]);
    clearTimeout(this.lightTimer);
    this.lightTimer = setTimeout(() => {
      for (const each of Object.values(this.lights)) editor.setDecorations(each, []);
    }, LIGHT_MS);
  }

  /** Undo works on what has the focus, so the editor has it for the time. */
  async undo(command: "undo" | "redo", uri: string, view: string): Promise<void> {
    const editor = editorOf(uri);
    if (!editor) return;
    await vscode.window.showTextDocument(editor.document, editor.viewColumn);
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

const cursorOf = ({ selection }: vscode.TextEditor): ToView => ({
  type: "cursor",
  position: { line: selection.active.line, character: selection.active.character },
});
