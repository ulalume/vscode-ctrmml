import path from "node:path";
import * as vscode from "vscode";

/** Longer than it takes from the end of one song to the start of the next. */
const RESTART_MS = 800;

/** Tells the menus whether a song plays, and names it in the status bar, where
 * a click stops it. */
export class PlaybackStatus implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  private playing: string | null = null;
  private isStopping = false;
  private endTimer: NodeJS.Timeout | undefined;

  constructor() {
    Object.assign(this.item, { name: "ctrmml Playback", tooltip: "Stop", command: "ctrmml.stop" });
    // The key outlives the extension host.
    void vscode.commands.executeCommand("setContext", "ctrmml.isPlaying", false);
  }

  /** The end that follows is not that of a song that starts again. */
  onStop(): void {
    this.isStopping = this.playing !== null;
  }

  onPlayback(uri: string, ticks: number | null): void {
    clearTimeout(this.endTimer);
    if (ticks !== null) return this.show(uri);
    this.endTimer = setTimeout(() => this.show(null), this.isStopping ? 0 : RESTART_MS);
    this.isStopping = false;
  }

  private show(playing: string | null): void {
    if (playing === this.playing) return;
    this.playing = playing;
    void vscode.commands.executeCommand("setContext", "ctrmml.isPlaying", playing !== null);
    if (playing === null) return this.item.hide();
    this.item.text = `$(ctrmml-stop) ${path.basename(vscode.Uri.parse(playing).fsPath)}`;
    this.item.show();
  }

  dispose(): void {
    clearTimeout(this.endTimer);
    this.item.dispose();
  }
}
