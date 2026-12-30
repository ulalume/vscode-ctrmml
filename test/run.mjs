// Runs suite.cjs in VS Code with an empty profile and a copy of `workspace`.
// VSCODE_PATH: the VS Code to use, else VSCODE_VERSION is downloaded.
// LSP_PATH: the language server to use, else the extension downloads its own.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runTests } from "@vscode/test-electron";

const extension = path.join(import.meta.dirname, "..");
// macOS limits the length of socket paths, so the profile has a short one.
const temp = await mkdtemp(path.join(tmpdir(), "ctrmml-"));
try {
  const workspace = path.join(temp, "workspace");
  await cp(path.join(extension, "test/workspace"), workspace, { recursive: true });
  if (process.env.LSP_PATH) {
    const file = path.join(workspace, ".vscode/settings.json");
    const settings = JSON.parse(await readFile(file, "utf8"));
    settings["ctrmml.languageServer.path"] = process.env.LSP_PATH;
    await writeFile(file, JSON.stringify(settings));
  }
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH,
    version: process.env.VSCODE_VERSION,
    extensionDevelopmentPath: extension,
    extensionTestsPath: path.join(extension, "test/suite.cjs"),
    launchArgs: [
      workspace,
      // The pages of the views load behind other windows too.
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      `--user-data-dir=${path.join(temp, "user")}`,
      `--extensions-dir=${path.join(temp, "extensions")}`,
    ],
  });
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
