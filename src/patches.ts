import * as vscode from "vscode";
import { runOnServer } from "./client";

/** Commands of the lenses on `@N` definitions. Every argument is a string. */
export const patchCommands = {
  "mml.previewPatch": (...args: string[]) => runOnServer("mml.previewPatch", args),
  "mml.loadPatch": loadPatch,
  "mml.savePatch": savePatch,
};

/** Open the completion list just after the type keyword. */
async function loadPatch(
  uri: string,
  _line: string,
  _type: string,
  _number: string,
  keywordLine: string,
  keywordEnd: string
): Promise<void> {
  const position = new vscode.Position(Number(keywordLine), Number(keywordEnd));
  await vscode.window.showTextDocument(vscode.Uri.parse(uri), {
    selection: new vscode.Range(position, position),
  });
  await vscode.commands.executeCommand("editor.action.triggerSuggest");
}

interface PatchFormat {
  name: string;
  extension: string;
  can_write: boolean;
}

/** Ask for a file, then have the server write the patch to it. */
async function savePatch(
  uri: string,
  line: string,
  type: string,
  number: string,
  _keywordLine: string,
  _keywordEnd: string,
  name: string
): Promise<void> {
  const all = (await runOnServer("ctrmml.patchFormats", [])) as PatchFormat[] | undefined;
  const formats = all?.filter((format) => format.can_write);
  if (!formats?.length) return;

  const song = vscode.Uri.parse(uri);
  const stem = song.path.split("/").pop()?.replace(/\.mml$/i, "") || "patch";
  const fileName = (name.trim() || `${stem}_@${number}`).replace(/[\\/\x00-\x1f]/g, "_");
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(song, "..", `${fileName}.${formats[0].extension}`),
    filters: Object.fromEntries(
      formats.map(({ name, extension }) => [`${name} (.${extension})`, [extension]])
    ),
    saveLabel: "Save patch",
    title: `Save @${number} as patch`,
  });
  if (!target) return;
  const extension = target.path.split(".").pop()?.toLowerCase();
  const format = formats.find((format) => format.extension === extension) ?? formats[0];
  await runOnServer("mml.savePatch", [uri, line, type, target.fsPath, format.extension]);
}
