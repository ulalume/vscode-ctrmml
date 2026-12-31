import * as path from "node:path";
import * as vscode from "vscode";
import { askServer } from "../client";
import { savePatch } from "../patches";
import type { Answers } from "./page";
import { smallDrive } from "./paths";

/** A path as a song has it: in the folder of the song, or absolute. */
function inSong(song: string, file: string): vscode.Uri {
  const uri = vscode.Uri.parse(song);
  return path.isAbsolute(file)
    ? uri.with({ path: vscode.Uri.file(file).path })
    : vscode.Uri.joinPath(uri, "..", file.replaceAll("\\", "/"));
}

type Mutes = [chip: number, mask: number][];
let mutes: Mutes = [];

/** Tells the server which channels are silent. */
export const sendMutes = () => askServer("ctrmml.setMutes", mutes);

/** The questions of the views, by name. */
export const requests: Answers = {
  readFile: async (song: string, file: string) =>
    new Uint8Array(await vscode.workspace.fs.readFile(inSong(song, file))).buffer,

  /** The WAV files of the workspace, as paths in the song. */
  async listWavs(song: string) {
    const uri = vscode.Uri.parse(song);
    const folder =
      vscode.workspace.getWorkspaceFolder(uri) ?? vscode.Uri.joinPath(uri, "..");
    const pattern = new vscode.RelativePattern(folder, "**/*.[wW][aA][vV]");
    const files = await vscode.workspace.findFiles(pattern);
    const start = path.posix.dirname(smallDrive(uri.path));
    return files
      .map((file) => path.posix.relative(start, smallDrive(file.path)))
      .sort((a, b) => a.localeCompare(b));
  },

  listPatches: (song: string) => askServer("ctrmml.fmPatches", [song]),
  tracks: (song: string) => askServer("ctrmml.tracks", [song]),
  cursorTick: (song: string, line: number, character: number) =>
    askServer("ctrmml.cursorTick", [song, line, character]),
  setMutes(masks: Mutes) {
    mutes = masks;
    return sendMutes();
  },

  savePatch,
  /** The channel is the first one that plays samples. */
  playPcm: (song: string, line: number) =>
    askServer("mml.previewPatch", [song, `${line}`, "pcm", "F"]),
};
