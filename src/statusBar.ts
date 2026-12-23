import * as vscode from "vscode";

const ITEMS: [priority: number, text: string, tooltip: string, command: string][] = [
  [100, "$(play) Play", "ctrmml: play", "ctrmml.play"],
  [95, "$(play-circle) Play Cursor", "ctrmml: play from cursor", "ctrmml.playFromCursor"],
  [90, "$(stop) Stop", "ctrmml: stop", "ctrmml.stop"],
  [80, "$(save) Export", "ctrmml: export", "ctrmml.exportMenu"],
  [70, "$(package) QuickROM", "ctrmml: quickrom", "ctrmml.quickromMenu"],
  [60, "$(link) Mdslink", "ctrmml: mdslink", "ctrmml.mdslinkMenu"],
];

/** Buttons in the status bar while a song is in the active editor. */
export function registerStatusBar(context: vscode.ExtensionContext): void {
  const items = ITEMS.map(([priority, text, tooltip, command]) => {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, priority);
    return Object.assign(item, { text, tooltip, command });
  });
  const update = (editor: vscode.TextEditor | undefined) => {
    for (const item of items) {
      if (editor?.document.languageId === "ctrmml") item.show();
      else item.hide();
    }
  };
  context.subscriptions.push(...items, vscode.window.onDidChangeActiveTextEditor(update));
  update(vscode.window.activeTextEditor);
}
