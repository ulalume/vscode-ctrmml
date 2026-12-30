import * as vscode from "vscode";
import type { FromView, ToView } from "./messages";
import { requests } from "./requests";
import { SongFollower } from "./song";

/** The views and the pages in `dist/` that they show. */
const PAGES = {
  "ctrmml.instruments": "instruments",
  "ctrmml.help": "help",
  "ctrmml.license": "license",
  "ctrmml.pianoRoll": "piano-roll",
};
const INSTRUMENTS = "ctrmml.instruments";
const PIANO_ROLL = "ctrmml.pianoRoll";

/** The views beside the song in the editor. */
export class Panels implements vscode.Disposable {
  /** The questions that the pages may ask. */
  readonly requests = requests;
  private readonly views = new Map<string, View>();
  private readonly song = new SongFollower((message) => this.send(message));
  private readonly subscriptions: vscode.Disposable[];
  /** The line for the Instruments view once it is there. */
  private lineToEdit: number | null = null;

  constructor(extension: vscode.Uri) {
    const root = vscode.Uri.joinPath(extension, "dist");
    void vscode.commands.executeCommand("setContext", "ctrmml.isActive", true);
    this.subscriptions = Object.entries(PAGES).map(([id, page]) =>
      vscode.window.registerWebviewViewProvider(
        id,
        { resolveWebviewView: (view) => this.open(id, new View(view, root, page)) },
        { webviewOptions: { retainContextWhenHidden: true } }
      )
    );
    const wavs = vscode.workspace.createFileSystemWatcher("**/*.[wW][aA][vV]");
    const onWav = () => this.send({ type: "wavChanged" });
    wavs.onDidChange(onWav);
    wavs.onDidCreate(onWav);
    wavs.onDidDelete(onWav);
    this.subscriptions.push(this.song, wavs);
  }

  dispose(): void {
    vscode.Disposable.from(...this.subscriptions).dispose();
  }

  /** Whether the page of a view is there. */
  isReady(id: string): boolean {
    return this.views.get(id)?.isReady ?? false;
  }

  /** The song that plays and its tick; null once it stops. */
  onPlayback(uri: string, ticks: number | null): void {
    this.send({ type: "playback", uri, ticks });
  }

  /** The editor keeps the focus. */
  async togglePianoRoll(): Promise<void> {
    if (this.views.get(PIANO_ROLL)?.isVisible) {
      await vscode.commands.executeCommand("workbench.action.closePanel");
    } else {
      await vscode.commands.executeCommand(`${PIANO_ROLL}.focus`, { preserveFocus: true });
    }
  }

  /** The Edit lens: shows the instrument at a line. */
  async editInstrument(uri: string, line: number): Promise<void> {
    if (this.song.uri?.toString() !== uri) {
      await vscode.window.showTextDocument(vscode.Uri.parse(uri));
    }
    this.lineToEdit = line;
    await vscode.commands.executeCommand(`${INSTRUMENTS}.focus`);
    const view = this.views.get(INSTRUMENTS);
    if (view?.isReady) this.sendLine(view);
  }

  private sendLine(view: View): void {
    if (this.lineToEdit === null) return;
    view.send({ type: "editInstrument", line: this.lineToEdit });
    this.lineToEdit = null;
  }

  /** To the views in sight; the others are told when they are shown. */
  private send(message: ToView): void {
    for (const view of this.views.values()) if (view.isListening) view.send(message);
  }

  private open(id: string, view: View): void {
    this.views.set(id, view);
    view.onShow = () => {
      this.song.greet((message) => view.send(message));
      if (id === INSTRUMENTS) this.sendLine(view);
    };
    view.onClose = () => {
      if (this.views.get(id) === view) this.views.delete(id);
    };
    view.onMessage = async (message) => {
      switch (message.type) {
        case "edit": {
          const isApplied = await this.song.edit(message);
          return view.send({ type: "edited", uri: message.uri, isApplied });
        }
        case "reveal":
          return this.song.reveal(message);
        case "undo":
        case "redo":
          return this.song.undo(message.type, message.uri, id);
      }
    };
  }
}

type OneWay = Exclude<FromView, { type: "ready" | "request" }>;

class View {
  /** Its page has asked for the song. */
  isReady = false;
  onShow = () => {};
  onClose = () => {};
  onMessage: (message: OneWay) => Promise<void> | void = () => {};
  /** Edits and undo steps run one after another. */
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly view: vscode.WebviewView,
    root: vscode.Uri,
    page: string
  ) {
    const { webview } = view;
    webview.options = { enableScripts: true, localResourceRoots: [root] };
    webview.onDidReceiveMessage((message: FromView) => this.receive(message));
    webview.html = html(webview, root, page);
    view.onDidChangeVisibility(() => {
      if (this.isListening) this.onShow();
    });
    view.onDidDispose(() => this.onClose());
  }

  get isVisible(): boolean {
    return this.view.visible;
  }

  get isListening(): boolean {
    return this.isReady && this.isVisible;
  }

  send(message: ToView): void {
    void this.view.webview.postMessage(message);
  }

  private receive(message: FromView): void {
    if (message.type === "ready") {
      this.isReady = true;
      this.onShow();
    } else if (message.type === "request") {
      const { id, name, args } = message;
      void requests[name](...args)
        .catch(() => null)
        .then((value) => this.send({ type: "answer", id, value: value ?? null }));
    } else {
      this.queue = this.queue.then(() => this.onMessage(message)).catch(() => {});
    }
  }
}

function html(webview: vscode.Webview, root: vscode.Uri, page: string): string {
  const { cspSource } = webview;
  const policy = [
    "default-src 'none'",
    `script-src ${cspSource} 'wasm-unsafe-eval'`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `img-src ${cspSource} data:`,
    `connect-src ${cspSource}`,
  ].join("; ");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <base href="${webview.asWebviewUri(root)}/" />
    <link rel="stylesheet" href="${page}.css" />
    <script type="module" src="${page}.js"></script>
  </head>
  <body></body>
</html>`;
}
