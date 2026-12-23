// Runs suite.cjs in VS Code with an empty profile and a copy of `workspace`.
// VSCODE_PATH: the VS Code to use, else VSCODE_VERSION is downloaded.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runTests } from "@vscode/test-electron";

const extension = path.join(import.meta.dirname, "..");
// macOS limits the length of socket paths, so the profile has a short one.
const temp = await mkdtemp(path.join(tmpdir(), "ctrmml-"));
try {
  const workspace = path.join(temp, "workspace");
  await cp(path.join(extension, "test/workspace"), workspace, { recursive: true });
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH,
    version: process.env.VSCODE_VERSION,
    extensionDevelopmentPath: extension,
    extensionTestsPath: path.join(extension, "test/suite.cjs"),
    launchArgs: [
      workspace,
      `--user-data-dir=${path.join(temp, "user")}`,
      `--extensions-dir=${path.join(temp, "extensions")}`,
    ],
  });
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
