const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const { executeCommand } = vscode.commands;
const extension = vscode.extensions.getExtension("ulalume.vscode-ctrmml");
const song = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, "song.mml");

let panels;
let exportTab;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The messages that a view is sent while `run` runs. */
async function messagesTo(id, run) {
  const view = panels.views.get(id);
  const messages = [];
  view.send = (message) => messages.push(message);
  try {
    await run(messages);
  } finally {
    delete view.send;
  }
  return messages;
}

/** The first truthy result of `probe`; fails after 30 seconds. */
async function until(what, probe) {
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    const value = await probe();
    if (value) return value;
    await pause(100);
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

  async "tells the views where the cursor goes"() {
    const other = vscode.Uri.joinPath(song, "../notes.txt");
    fs.writeFileSync(other.fsPath, "");
    const editor = await vscode.window.showTextDocument(song, { preview: false });
    editor.selection = new vscode.Selection(12, 1, 12, 1);
    await pause(200);
    const messages = await messagesTo("ctrmml.instruments", async () => {
      await editor.edit((builder) => builder.insert(new vscode.Position(0, 0), "; a\n"));
      await pause(200);
      await executeCommand("undo");
      await pause(200);
      await vscode.window.showTextDocument(other, { preview: false });
      await vscode.window.showTextDocument(song);
      await pause(200);
    });
    assert.deepEqual(
      messages
        .filter(({ type }) => type === "cursor")
        .map(({ position, isMoved }) => [position.line, position.character, isMoved]),
      [
        [13, 1, false],
        [12, 1, false],
        [12, 1, true],
      ]
    );
  },

  async "shows a song that is behind another tab"() {
    const uri = song.toString();
    const visible = () =>
      vscode.window.visibleTextEditors.map(({ document }) => path.basename(document.fileName));
    await vscode.window.showTextDocument(vscode.Uri.joinPath(song, "../notes.txt"));
    assert.deepEqual(visible(), ["notes.txt"]);
    const at = { line: 4, character: 0 };
    await panels.song.reveal({ uri, start: at, end: at, light: false });
    assert.deepEqual(visible(), ["notes.txt"]);
    await panels.song.reveal({ uri, start: at, end: at, light: "lines" });
    assert.deepEqual(visible(), ["song.mml"]);
  },

  async "refuses edits of a song that is read-only"() {
    const { showWarningMessage } = vscode.window;
    const { document } = await vscode.window.showTextDocument(song);
    const at = { line: 0, character: 0 };
    const edit = () =>
      panels.song.edit({
        uri: song.toString(),
        version: document.version,
        edit: { start: at, end: at, text: ";" },
        startsStep: true,
      });
    const warnings = [];
    vscode.window.showWarningMessage = async (message) => void warnings.push(message);
    try {
      await executeCommand("workbench.action.files.setActiveEditorReadonlyInSession");
      assert.deepEqual([await edit(), await edit()], [false, false]);
      assert.deepEqual(warnings, ["Cannot edit song.mml. It may be read-only."]);
    } finally {
      vscode.window.showWarningMessage = showWarningMessage;
      await executeCommand("workbench.action.files.resetActiveEditorReadonlyInSession");
    }
    assert.equal(await edit(), true);
    await executeCommand("undo");
  },

  async "tells a hidden view what it missed"() {
    const id = "ctrmml.pianoRoll";
    const uri = song.toString();
    const isShown = (shown) => () => panels.views.get(id).isVisible === shown;
    await executeCommand(`${id}.focus`);
    await until("shown", isShown(true));
    const messages = await messagesTo(id, async (messages) => {
      panels.onPlayback(uri, 5);
      await executeCommand("ctrmml.togglePianoRoll");
      await until("hidden", isShown(false));
      panels.onPlayback(uri, 6);
      panels.onPlayback(uri, null);
      assert.equal(messages.at(-1).ticks, 5);
      await executeCommand("ctrmml.togglePianoRoll");
      await until("the end", () => messages.at(-1).ticks === null);
    });
    assert.deepEqual(
      messages.filter(({ type }) => type === "playback").map(({ ticks }) => ticks),
      [5, null]
    );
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
      assert.equal(await chooseOutput("rom", ["/song.mml"]), "sub/game.bin");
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

  async "measures unsaved text and lists the songs that are there"() {
    const { showErrorMessage } = vscode.window;
    const { linkInfo, songInfo, exportSongs } = exportTab.answers;
    const uri = vscode.Uri.joinPath(song, "../sub/other.mml");
    const { document } = await vscode.window.showTextDocument(uri);
    const write = async (text) => {
      const change = new vscode.WorkspaceEdit();
      change.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), text);
      await vscode.workspace.applyEdit(change);
    };
    assert.match((await linkInfo("rom", ["/sub/other.mml"])).error, /unknown MML command/);
    await write("A o4 c\n");
    assert.equal(document.isDirty, true);
    const linked = () => linkInfo("rom", ["/sub/other.mml"]);
    await until("the unsaved text", async () => !("error" in (await linked())));

    let error;
    vscode.window.showErrorMessage = async (message) => void (error = message);
    // VS Code does not save over a file that changed meanwhile.
    fs.writeFileSync(uri.fsPath, "A o4 c d e f g\n");
    try {
      await exportSongs("rom", ["/sub/other.mml"]);
    } finally {
      vscode.window.showErrorMessage = showErrorMessage;
    }
    assert.equal(error, "Genesis ROM export failed: sub/other.mml could not be saved");
    await executeCommand("workbench.action.files.revert");
    await executeCommand("workbench.action.closeActiveEditor");

    const title = Buffer.from([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]);
    fs.writeFileSync(uri.fsPath, Buffer.concat([Buffer.from("#title "), title, Buffer.from("\nA c\n")]));
    assert((await songInfo("/sub/other.mml")).size > 0);

    await exportTab.open([uri]);
    fs.renameSync(uri.fsPath, uri.fsPath.replace("other", "renamed"));
    await until("the new name", () => exportTab.songs.has("/sub/renamed.mml"));
    assert.deepEqual([...exportTab.songs.keys()].sort(), ["/song.mml", "/sub/renamed.mml"]);
  },

  async "restarts the server when its settings change"() {
    let wasStarted = false;
    const { onServerStart } = panels;
    panels.onServerStart = () => ((wasStarted = true), onServerStart.call(panels));
    const config = vscode.workspace.getConfiguration("ctrmml.languageServer");
    const { Workspace } = vscode.ConfigurationTarget;
    await config.update("initializationOptions", { code_lens_icons: "text" }, Workspace);
    await config.update("env", { CTRMML_TEST: "1" }, Workspace);
    await until("plain lens titles", async () =>
      (await lenses()).some(({ command }) => command.title === "Edit")
    );
    assert(wasStarted);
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
