import * as vscode from "vscode";
import { isServerRunning, runOnServer } from "./client";

/** Runs a server command on the song in the active editor. Without one the
 * server takes the document it saw last. */
const onSong =
  (command: string, withCursor = false) =>
  (...args: unknown[]) => {
    const editor = vscode.window.activeTextEditor;
    if (args.length === 0 && editor?.document.languageId === "ctrmml") {
      const { line, character } = editor.selection.active;
      args = [editor.document.uri.toString(), ...(withCursor ? [line, character] : [])];
    }
    return runOnServer(command, args);
  };

/** Lets the user pick one of `items`, which map labels to commands. */
const menu = (placeHolder: string, items: Record<string, string>) => async () => {
  if (!isServerRunning()) return;
  const label = await vscode.window.showQuickPick(Object.keys(items), { placeHolder });
  if (label) await vscode.commands.executeCommand(items[label]);
};

export const songCommands = {
  "ctrmml.play": onSong("ctrmml.play"),
  "ctrmml.playFromCursor": onSong("ctrmml.playFromCursor", true),
  "ctrmml.stop": onSong("ctrmml.stop"),
  "ctrmml.exportVgm": onSong("ctrmml.exportVgm"),
  "ctrmml.exportWav": onSong("ctrmml.exportWav"),
  "ctrmml.exportMenu": menu("ctrmml: export", {
    "Export VGM": "ctrmml.exportVgm",
    "Export WAV": "ctrmml.exportWav",
  }),
  "ctrmml.mdslinkFile": onSong("ctrmml.mdslinkFile"),
  "ctrmml.mdslinkDirectory": onSong("ctrmml.mdslinkDirectory"),
  "ctrmml.mdslinkFromConfig": onSong("ctrmml.mdslinkFromConfig"),
  "ctrmml.mdslinkMenu": menu("ctrmml: mdslink", {
    "mdslink file": "ctrmml.mdslinkFile",
    "mdslink directory": "ctrmml.mdslinkDirectory",
    "mdslink from mdslink.json": "ctrmml.mdslinkFromConfig",
  }),
  "ctrmml.quickromFile": onSong("ctrmml.quickromFile"),
  "ctrmml.quickromDirectory": onSong("ctrmml.quickromDirectory"),
  "ctrmml.quickromFromConfig": onSong("ctrmml.quickromFromConfig"),
  "ctrmml.quickromMenu": menu("ctrmml: quickrom", {
    "quickrom file": "ctrmml.quickromFile",
    "quickrom directory": "ctrmml.quickromDirectory",
    "quickrom from quickrom.json": "ctrmml.quickromFromConfig",
  }),
};
