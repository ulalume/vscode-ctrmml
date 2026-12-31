import * as vscode from "vscode";
import { ExecuteCommandRequest, LanguageClient, State } from "vscode-languageclient/node";
import { exists, installedServer } from "./server";

let client: LanguageClient | undefined;
/** Starts and stops run one after another. */
let queue: Promise<void> = Promise.resolve();

export interface ClientOptions {
  /** Where the server is installed. */
  storage: string;
  outputChannel: vscode.LogOutputChannel;
  /** Commands the extension registers itself. */
  commands: string[];
  /** The song that plays and its tick; null once it stops. */
  onPlayback(uri: string, ticks: number | null): void;
  /** The server started, also by itself after it failed. */
  onStart(): void;
}

export function restartClient(options: ClientOptions): Promise<void> {
  queue = queue.then(async () => {
    await stop();
    await start(options);
  });
  return queue;
}

export function stopClient(): Promise<void> {
  return (queue = queue.then(stop));
}

async function start(options: ClientOptions): Promise<void> {
  const { storage, outputChannel, commands, onPlayback, onStart } = options;
  const config = vscode.workspace.getConfiguration("ctrmml.languageServer");
  let command = config.get<string>("path")?.trim();
  try {
    if (!command) {
      command = await installedServer(storage);
    } else if (!(await exists(command))) {
      throw new Error(`not found at configured path: ${command}`);
    }
  } catch (error) {
    vscode.window.showErrorMessage(`ctrmml-lsp: ${errorMessage(error)}`);
    return;
  }

  client = new LanguageClient(
    "ctrmml-lsp",
    "ctrmml language server",
    {
      command,
      args: config.get<string[]>("args") ?? [],
      options: { env: { ...process.env, ...config.get<Record<string, string>>("env") } },
    },
    {
      documentSelector: [{ scheme: "file", language: "ctrmml" }],
      outputChannel,
      // camelCase: the server reads a snake_case key of the user's first.
      initializationOptions: {
        codeLensIcons: "codicon",
        codeLensEdit: true,
        commandCodeActions: false,
        clientCommands: commands,
        fmPickerHierarchy: true,
        playbackNotifications: true,
        ...config.get<object>("initializationOptions"),
      },
    }
  );
  let playing: string | null = null;
  client.onNotification(
    "ctrmml/playback",
    ({ uri, ticks }: { uri: string; ticks: number | null }) => {
      playing = ticks === null ? null : uri;
      onPlayback(uri, ticks);
    }
  );
  client.onDidChangeState(({ newState }) => {
    if (newState === State.Running) onStart();
    // The song ends with the server, which cannot tell it then.
    if (newState !== State.Stopped || playing === null) return;
    onPlayback(playing, null);
    playing = null;
  });
  // The client reports a failed start itself.
  await client.start().catch(() => undefined);
}

async function stop(): Promise<void> {
  const current = client;
  client = undefined;
  // Rejects when the server is not running.
  await current?.dispose().catch(() => undefined);
}

/** Whether the server runs; tells the user when it does not. */
export function isServerRunning(): boolean {
  if (client?.isRunning()) return true;
  vscode.window.showWarningMessage("ctrmml language server is not running.");
  return false;
}

/** The result of a server command; null if the server fails or does not run. */
export async function askServer(
  command: string,
  args: unknown[],
  token?: vscode.CancellationToken
): Promise<unknown> {
  if (!client?.isRunning()) return null;
  return client
    .sendRequest(ExecuteCommandRequest.type, { command, arguments: args }, token)
    .catch(() => null);
}

/** The result of a server command, or `undefined` after showing its failure. */
export async function runOnServer(command: string, args: unknown[]): Promise<unknown> {
  if (!isServerRunning()) return undefined;
  try {
    return await client?.sendRequest("workspace/executeCommand", { command, arguments: args });
  } catch (error) {
    vscode.window.showErrorMessage(`${command} failed: ${errorMessage(error)}`);
    return undefined;
  }
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}
