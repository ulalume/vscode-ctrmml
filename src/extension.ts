import * as vscode from "vscode";
import { restartClient, runOnServer, stopClient } from "./client";
import { songCommands } from "./commands";
import { Panels } from "./panels/views";
import { PlaybackStatus } from "./playbackStatus";

/** Settings changes within this interval cause one restart. */
const RESTART_DELAY_MS = 400;
/** The server reads the other settings again itself. */
const RESTART_SETTINGS = ["path", "args", "env"].map((name) => `ctrmml.languageServer.${name}`);

/** Gives the views to the tests. */
export async function activate(context: vscode.ExtensionContext): Promise<Panels | undefined> {
  const panels = new Panels(context.extensionUri);
  const playback = new PlaybackStatus();
  context.subscriptions.push(panels, playback);
  const commands = {
    ...songCommands,
    "ctrmml.stop": () => {
      playback.onStop();
      return songCommands["ctrmml.stop"]();
    },
    "ctrmml.togglePianoRoll": () => panels.togglePianoRoll(),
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
  return context.extensionMode === vscode.ExtensionMode.Test ? panels : undefined;
}

export const deactivate = stopClient;
