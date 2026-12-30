import * as vscode from "vscode";
import { isServerRunning, runOnServer } from "./client";

/** Runs a server command on the song in the active editor, or on the one that a
 * menu names. Without one the server takes the document it saw last. */
const onSong =
  (command: string, withCursor = false) =>
  (song?: vscode.Uri) => {
    const { activeTextEditor, visibleTextEditors } = vscode.window;
    const editor = song
      ? [activeTextEditor, ...visibleTextEditors].find(
          (each) => each?.document.uri.toString() === song.toString()
        )
      : activeTextEditor;
    if (editor?.document.languageId !== "ctrmml") return runOnServer(command, []);
    const { line, character } = editor.selection.active;
    const cursor = withCursor ? [line, character] : [];
    return runOnServer(command, [editor.document.uri.toString(), ...cursor]);
  };

/** The song in the active editor. */
export function songInEditor(): vscode.Uri | undefined {
  const document = vscode.window.activeTextEditor?.document;
  return document?.languageId === "ctrmml" ? document.uri : undefined;
}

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
  "ctrmml.mdslinkFile": onSong("ctrmml.mdslinkFile"),
  "ctrmml.mdslinkDirectory": onSong("ctrmml.mdslinkDirectory"),
  "ctrmml.mdslinkFromConfig": onSong("ctrmml.mdslinkFromConfig"),
  "ctrmml.mdslinkMenu": menu("Mdslink", {
    File: "ctrmml.mdslinkFile",
    Directory: "ctrmml.mdslinkDirectory",
    "From mdslink.json": "ctrmml.mdslinkFromConfig",
  }),
  "ctrmml.quickromFile": onSong("ctrmml.quickromFile"),
  "ctrmml.quickromDirectory": onSong("ctrmml.quickromDirectory"),
  "ctrmml.quickromFromConfig": onSong("ctrmml.quickromFromConfig"),
  "ctrmml.quickromMenu": menu("QuickROM", {
    File: "ctrmml.quickromFile",
    Directory: "ctrmml.quickromDirectory",
    "From quickrom.json": "ctrmml.quickromFromConfig",
  }),
};
