const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const { executeCommand } = vscode.commands;
const extension = vscode.extensions.getExtension("ulalume.vscode-ctrmml");
const song = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, "song.mml");

let panels;
let exportTab;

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

  async "shows the song in the views"() {
    for (const { id } of Object.values(extension.packageJSON.contributes.views).flat()) {
      await executeCommand(`${id}.focus`);
      await until(id, () => panels.isReady(id));
    }
  },

  async "toggles the piano roll"() {
    const isShown = (shown) => () => panels.views.get("ctrmml.pianoRoll").isVisible === shown;
    await until("shown", isShown(true));
    await executeCommand("ctrmml.togglePianoRoll");
    await until("hidden", isShown(false));
    await executeCommand("ctrmml.togglePianoRoll");
    await until("shown again", isShown(true));
  },

  async "opens an instrument with its lens"() {
    await executeCommand("workbench.action.closeAuxiliaryBar");
    await run(await lens("$(edit) Edit"));
    assert(panels.isReady("ctrmml.instruments"));
  },

  async "gives the views the tracks, the tick at the cursor, patches and files"() {
    const { tracks, cursorTick, listPatches, listWavs, readFile } = panels.requests;
    const uri = song.toString();
    assert.deepEqual(
      (await tracks(uri)).tracks.map(({ id }) => id),
      [0, 6]
    );
    assert.equal(typeof (await cursorTick(uri, 0, 0)).tick, "number");
    assert.deepEqual(await listWavs(uri), ["samples/hat.wav"]);
    assert.equal((await readFile(uri, "samples/hat.wav")).byteLength, 45);
    assert.deepEqual(await listPatches(uri), []);
  },

  async "saves a patch to the chosen file"() {
    const { showSaveDialog } = vscode.window;
    let options;
    const target = vscode.Uri.joinPath(song, "../saved.tfi");
    vscode.window.showSaveDialog = async (given) => ((options = given), target);
    try {
      await panels.requests.savePatch(song.toString(), 4, 1, "lead patch");
    } finally {
      vscode.window.showSaveDialog = showSaveDialog;
    }
    assert.match(path.basename(options.defaultUri.fsPath), /^lead patch\./);
    assert.equal(fs.statSync(target.fsPath).size, 42);
  },

  async "exports the song in the editor"() {
    await vscode.window.showTextDocument(song);
    // The menu of the editor names the song, the Command Palette does not.
    for (const [type, args] of Object.entries({ Vgm: [song, { groupId: 0 }], Wav: [] })) {
      await executeCommand(`ctrmml.export${type}`, ...args);
      const files = fs.readdirSync(path.dirname(song.fsPath));
      assert(files.some((name) => name.endsWith(`.${type.toLowerCase()}`)), type);
    }
  },

  async "measures and exports the songs of the Export tab"() {
    const { showSaveDialog, showErrorMessage } = vscode.window;
    const folder = path.dirname(song.fsPath);
    const other = vscode.Uri.joinPath(song, "../sub/other.mml");
    fs.mkdirSync(path.dirname(other.fsPath));
    fs.writeFileSync(other.fsPath, "#platform mdsdrv\nA @77 c4\n");
    await executeCommand("ctrmml.export", song, { groupId: 0 });
    await until("songs", () => exportTab.songs.size === 2);

    const { songInfo, linkInfo, output, chooseOutput, exportSongs } = exportTab.answers;
    const info = await songInfo("/song.mml");
    assert(info.size > 0 && info.introSamples > 0 && info.linesUp === true);
    const linked = await linkInfo("rom", ["/song.mml"]);
    assert.equal(linked.driverSize, 32768);
    const bad = await linkInfo("mdslink", ["/sub/other.mml"]);
    assert.match(bad.error, /^\/sub\/other\.mml:2:\d+: MDSDRV: Instrument @77/);

    assert.equal(await output("wav", ["/song.mml"]), "Next to the song");
    assert.equal(await output("rom", ["/song.mml"]), "song.bin");
    assert.equal(await output("rom", ["/song.mml", "/sub/other.mml"]), "quickrom.bin");
    assert.equal(await output("mdslink", ["/song.mml"]), "./");
    let error;
    vscode.window.showSaveDialog = async () => vscode.Uri.joinPath(song, "../sub/game.bin");
    vscode.window.showErrorMessage = async (message) => void (error = message);
    try {
      assert.equal(await chooseOutput("rom", ["/song.mml"]), path.join("sub", "game.bin"));
      await exportSongs("vgm", ["/song.mml"]);
      await exportSongs("rom", ["/song.mml"]);
      await exportSongs("mdslink", ["/song.mml"]);
      assert.equal(error, undefined);
      for (const name of ["song.vgm", "sub/game.bin", "mdsseq.bin", "mdspcm.bin", "mdsseq.h"]) {
        assert(fs.existsSync(path.join(folder, name)), name);
      }
      fs.writeFileSync(other.fsPath, "A o4 c yyy\n");
      await exportSongs("wav", ["/song.mml", "/sub/other.mml"]);
      assert.equal(error, "WAV export failed: sub/other.mml:1:8: unknown MML command");
    } finally {
      Object.assign(vscode.window, { showSaveDialog, showErrorMessage });
    }
  },

  async "restarts the server when its settings change"() {
    const config = vscode.workspace.getConfiguration("ctrmml.languageServer");
    const { Workspace } = vscode.ConfigurationTarget;
    await config.update("initializationOptions", { code_lens_icons: "text" }, Workspace);
    await config.update("env", { CTRMML_TEST: "1" }, Workspace);
    await until("plain lens titles", async () =>
      (await lenses()).some(({ command }) => command.title === "Edit")
    );
  },
};

exports.run = async () => {
  await vscode.window.showTextDocument(song);
  ({ panels, exportTab } = await extension.activate());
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
