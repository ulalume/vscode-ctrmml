const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const { executeCommand } = vscode.commands;
const extension = vscode.extensions.getExtension("ulalume.vscode-ctrmml");
const song = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, "song.mml");

/** The first truthy result of `probe`; fails after 30 seconds. */
async function until(what, probe) {
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    const value = await probe();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`timed out: ${what}`);
}

const lenses = async () =>
  (await executeCommand("vscode.executeCodeLensProvider", song, 20)).filter(
    ({ command }) => command?.command
  );
const lens = async (title) => (await lenses()).find(({ command }) => command.title === title).command;
const run = ({ command, arguments: args }) => executeCommand(command, ...args);

const tests = {
  async "registers every contributed command"() {
    const registered = await vscode.commands.getCommands(true);
    for (const { command } of extension.packageJSON.contributes.commands) {
      assert(registered.includes(command), command);
    }
  },

  async "colours a song"() {
    const tokens = await executeCommand("_workbench.captureSyntaxTokens", song);
    const scopes = Object.fromEntries(tokens.map(({ c, t }) => [c.trim(), t.split(" ").pop()]));
    assert.equal(scopes["#composer"], "keyword.control.meta.ctrmml");
    assert.equal(scopes["nobody"], "string.unquoted.ctrmml");
    assert.equal(scopes["mdsdrv"], "keyword.control.value.ctrmml");
    assert.equal(scopes["fm"], "entity.name.type.instrument.ctrmml");
    assert.equal(scopes["l8"], "keyword.control.command.ctrmml");
    assert.equal(scopes["; melody"], "comment.line.semicolon.ctrmml");
  },

  async "outlines the song"() {
    const symbols = await executeCommand("vscode.executeDocumentSymbolProvider", song);
    assert.deepEqual(
      symbols.map(({ name, detail }) => `${name} ${detail}`),
      ["#title ", "#composer nobody", "#platform mdsdrv", "@1 fm lead patch", "@2 psg", "A FM1", "G PSG1"]
    );
  },

  async "completes a meta value"() {
    const { items } = await executeCommand(
      "vscode.executeCompletionItemProvider",
      song,
      new vscode.Position(2, "#platform ".length)
    );
    assert(items.some(({ label }) => label === "mdsdrv"));
  },

  async "puts the cursor after the type for Load"() {
    await run(await lens("$(folder-opened) Load"));
    const { active } = vscode.window.activeTextEditor.selection;
    assert.deepEqual([active.line, active.character], [4, 5]);
    await executeCommand("hideSuggestWidget");
  },

  async "saves a patch to the chosen file"() {
    const { showSaveDialog } = vscode.window;
    let options;
    const target = vscode.Uri.joinPath(song, "../saved.tfi");
    vscode.window.showSaveDialog = async (given) => ((options = given), target);
    try {
      await run(await lens("$(save) Save"));
    } finally {
      vscode.window.showSaveDialog = showSaveDialog;
    }
    assert.match(path.basename(options.defaultUri.fsPath), /^lead patch\./);
    assert.equal(fs.statSync(target.fsPath).size, 42);
  },

  async "exports the song in the editor"() {
    await vscode.window.showTextDocument(song);
    await executeCommand("ctrmml.exportVgm");
    const vgm = fs.readdirSync(path.dirname(song.fsPath)).find((name) => name.endsWith(".vgm"));
    assert(vgm);
  },

  async "restarts the server when its settings change"() {
    const config = vscode.workspace.getConfiguration("ctrmml.languageServer");
    const { Workspace } = vscode.ConfigurationTarget;
    await config.update("initializationOptions", { code_lens_icons: "text" }, Workspace);
    await config.update("env", { CTRMML_TEST: "1" }, Workspace);
    await until("plain lens titles", async () =>
      (await lenses()).some(({ command }) => command.title === "Load")
    );
  },
};

exports.run = async () => {
  await vscode.window.showTextDocument(song);
  await extension.activate();
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`ok - ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`not ok - ${name}\n${error.stack}`);
    }
  }
  assert.equal(failed, 0, `${failed} failed`);
};
