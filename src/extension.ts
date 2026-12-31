import * as vscode from "vscode";
import { restartClient, runOnServer, stopClient } from "./client";
import { songCommands, songInEditor } from "./commands";
import { ExportTab } from "./panels/exportTab";
import { Panels } from "./panels/views";
import { PlaybackStatus } from "./playbackStatus";

/** Settings changes within this interval cause one restart. */
const RESTART_DELAY_MS = 400;
/** The server reads the other settings again itself. */
const RESTART_SETTINGS = ["path", "args", "env"].map((name) => `ctrmml.languageServer.${name}`);

/** Gives the views to the tests. */
export async function activate(context: vscode.ExtensionContext) {
  const panels = new Panels(context.extensionUri);
  const playback = new PlaybackStatus();
  const exportTab = new ExportTab(
    vscode.Uri.joinPath(context.extensionUri, "dist"),
    context.workspaceState
  );
  context.subscriptions.push(panels, playback, exportTab);
  const commands = {
    ...songCommands,
    "ctrmml.stop": () => {
      playback.onStop();
      return songCommands["ctrmml.stop"]();
    },
    "ctrmml.togglePianoRoll": () => panels.togglePianoRoll(),
    /** The Explorer gives what is under the pointer, and all that is selected. */
    "ctrmml.export": (target?: vscode.Uri, selected?: unknown) => {
      const song = target ?? songInEditor();
      return exportTab.open(Array.isArray(selected) ? selected : song ? [song] : []);
    },
    // The lenses of `@N` definitions; every argument is a string.
    "mml.editInstrument": (uri: string, line: string) => panels.editInstrument(uri, Number(line)),
    "mml.previewPatch": (...args: string[]) => runOnServer("mml.previewPatch", args),
  };
  for (const [id, run] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, run));
  }

  const outputChannel = vscode.window.createOutputChannel("ctrmml language server", { log: true });
  const restart = () =>
    restartClient({
      storage: context.globalStorageUri.fsPath,
      outputChannel,
      commands: Object.keys(commands),
      onPlayback: (uri, ticks) => {
        panels.onPlayback(uri, ticks);
        playback.onPlayback(uri, ticks);
      },
      onStart: () => {
        panels.onServerStart();
        exportTab.onServerStart();
      },
    });
  let timer: NodeJS.Timeout | undefined;
  context.subscriptions.push(
    outputChannel,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (RESTART_SETTINGS.some((setting) => event.affectsConfiguration(setting))) {
        clearTimeout(timer);
        timer = setTimeout(restart, RESTART_DELAY_MS);
      }
    }),
    { dispose: () => clearTimeout(timer) }
  );
  await restart();
  return context.extensionMode === vscode.ExtensionMode.Test ? { panels, exportTab } : undefined;
}

export const deactivate = stopClient;
