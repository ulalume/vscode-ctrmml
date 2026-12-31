import * as vscode from "vscode";
import type { FromView, ToView } from "./messages";

/** The answers to the questions of a page, by name. */
export type Answers = Record<string, (...args: any[]) => Promise<unknown>>;

/** Shows a page of `dist/`. */
export function showPage(webview: vscode.Webview, root: vscode.Uri, page: string): void {
  webview.options = { enableScripts: true, localResourceRoots: [root] };
  webview.html = html(webview, root, page);
}

/** Answers a question of a page; a failure with null. */
export async function answer(
  webview: vscode.Webview,
  answers: Answers,
  { id, name, args }: Extract<FromView, { type: "request" }>
): Promise<void> {
  const value = await answers[name](...args).catch(() => null);
  const message: ToView = { type: "answer", id, value: value ?? null };
  void webview.postMessage(message);
}

function html(webview: vscode.Webview, root: vscode.Uri, page: string): string {
  const { cspSource } = webview;
  const policy = [
    "default-src 'none'",
    `script-src ${cspSource} 'wasm-unsafe-eval'`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `img-src ${cspSource} data:`,
    `connect-src ${cspSource}`,
  ].join("; ");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <base href="${webview.asWebviewUri(root)}/" />
    <link rel="stylesheet" href="${page}.css" />
    <script type="module" src="${page}.js"></script>
  </head>
  <body></body>
</html>`;
}
