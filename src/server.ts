import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";

/** Release of language-server-ctrmml the extension is tested with. */
const VERSION = "0.11.0";
const RELEASES = "https://github.com/ulalume/language-server-ctrmml/releases/download";
const DOWNLOAD_TIMEOUT_MS = 300_000;

const WINDOWS = process.platform === "win32";
const OS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "macos",
  linux: "linux",
  win32: "windows",
};
/** Reads .tar.gz and .zip. The tar on `PATH` may not read .zip on Windows. */
const TAR = WINDOWS ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

export const exists = (file: string): Promise<boolean> =>
  fs.access(file).then(
    () => true,
    () => false
  );

/** Path of the server under `storage`, installed on first use. */
export async function installedServer(storage: string): Promise<string> {
  const directory = `ctrmml-lsp-v${VERSION}`;
  const binaryName = WINDOWS ? "ctrmml-lsp.exe" : "ctrmml-lsp";
  const binary = path.join(storage, directory, binaryName);
  if (await exists(binary)) return binary;

  const os = OS[process.platform];
  if (!os || !["arm64", "x64"].includes(process.arch)) {
    throw new Error(`unsupported platform ${process.platform} ${process.arch}`);
  }
  const asset = `ctrmml-lsp-${VERSION}-${os}-${process.arch}.${WINDOWS ? "zip" : "tar.gz"}`;
  await fs.mkdir(storage, { recursive: true });
  const temp = await fs.mkdtemp(path.join(storage, ".tmp-"));
  try {
    await extract(`${RELEASES}/v${VERSION}/${asset}`, temp);
    await fs.chmod(path.join(temp, binaryName), 0o755);
    await fs.rename(temp, path.dirname(binary)).catch(async () => {
      // Another window may have installed the same version meanwhile.
      if (await exists(binary)) return;
      await fs.rm(path.dirname(binary), { recursive: true, force: true });
      await fs.rename(temp, path.dirname(binary));
    });
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
  await removeOtherVersions(storage, directory);
  return binary;
}

async function extract(url: string, directory: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status} for ${url}`);
  const archive = path.join(directory, "archive");
  await fs.writeFile(archive, Buffer.from(await response.arrayBuffer()));
  await promisify(execFile)(TAR, ["-xf", archive, "-C", directory]);
  await fs.rm(archive);
}

/** Best effort: on Windows a server running in another window stays. */
async function removeOtherVersions(storage: string, keep: string): Promise<void> {
  const others = (await fs.readdir(storage)).filter(
    (name) => name.startsWith("ctrmml-lsp-") && name !== keep
  );
  await Promise.allSettled(
    others.map((name) => fs.rm(path.join(storage, name), { recursive: true, force: true }))
  );
}
