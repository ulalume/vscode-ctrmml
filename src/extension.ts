import * as vscode from "vscode";
import { restartClient, stopClient } from "./client";
import { songCommands } from "./commands";
import { patchCommands } from "./patches";
import { registerStatusBar } from "./statusBar";

/** Settings changes within this interval cause one restart. */
const RESTART_DELAY_MS = 400;
/** The server reads the other settings again itself. */
const RESTART_SETTINGS = ["path", "args", "env"].map((name) => `ctrmml.languageServer.${name}`);

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const commands = { ...songCommands, ...patchCommands };
  for (const [id, run] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, run));
  }
  registerStatusBar(context);

  const outputChannel = vscode.window.createOutputChannel("ctrmml language server", { log: true });
  const restart = () =>
    restartClient({
      storage: context.globalStorageUri.fsPath,
      outputChannel,
      commands: Object.keys(commands),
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
}

export const deactivate = stopClient;
