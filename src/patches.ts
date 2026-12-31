import { PATCH_SAVE_FORMATS } from "ctrmml-panels/wasm/instrument-formats";
import * as vscode from "vscode";
import { runOnServer } from "./client";

interface PatchFormat {
  name: string;
  extension: string;
  can_write: boolean;
}

/** Ask for a file, then have the server write the FM patch at a line to it. */
export async function savePatch(
  uri: string,
  line: number,
  number: number,
  name: string
): Promise<void> {
  const all = (await runOnServer("ctrmml.patchFormats", [])) as PatchFormat[] | undefined;
  const writable = all?.filter((format) => format.can_write) ?? [];
  const formats = PATCH_SAVE_FORMATS.flatMap(
    (extension) => writable.find((format) => format.extension === extension) ?? []
  );
  if (formats.length === 0) return;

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
  const format = writable.find((format) => format.extension === extension) ?? formats[0];
  await runOnServer("mml.savePatch", [uri, `${line}`, "fm", target.fsPath, format.extension]);
}
