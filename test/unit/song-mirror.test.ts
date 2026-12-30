import assert from "node:assert/strict";
import { test } from "node:test";
import type { Edit } from "../../src/panels/messages.ts";
import { SongMirror } from "../../webview/song-mirror.ts";

/** An editor that takes messages when `deliver` says so. */
function editorWith(text: string) {
  const editor = {
    text,
    version: 1,
    steps: 0,
    changes: 0,
    toEditor: [] as (() => void)[],
    toMirror: [] as (() => void)[],
    isReadOnly: false,
    replace({ start, end, text: inserted }: Edit) {
      const offset = ({ line, character }: Edit["start"]) =>
        editor.text.split("\n").slice(0, line).join("\n").length + (line ? 1 : 0) + character;
      editor.set(
        editor.text.slice(0, offset(start)) + inserted + editor.text.slice(offset(end))
      );
    },
    set(next: string) {
      editor.text = next;
      const version = ++editor.version;
      editor.toMirror.push(() => mirror.update(version, next.replaceAll("\n", "\r\n")));
    },
    deliver() {
      while (editor.toEditor.length + editor.toMirror.length > 0) {
        editor.toEditor.shift()?.();
        editor.toMirror.shift()?.();
      }
    },
  };
  const mirror = new SongMirror(
    (version, edit, startsStep) =>
      editor.toEditor.push(() => {
        const isApplied = version === editor.version && !editor.isReadOnly;
        if (isApplied) editor.replace(edit);
        if (isApplied && startsStep) editor.steps++;
        editor.toMirror.push(() => mirror.answer(isApplied));
      }),
    () => editor.changes++
  );
  mirror.update(1, text);
  editor.changes = 0;
  return { editor, mirror };
}

test("an edit shows at once and reaches the editor", async () => {
  const { editor, mirror } = editorWith("@1 fm\nA c\n");
  mirror.write("@1 fm\nA d\n");
  assert.equal(mirror.text, "@1 fm\nA d\n");
  assert.equal(editor.text, "@1 fm\nA c\n");
  const settled = mirror.settled().then(() => editor.text);
  editor.deliver();
  assert.equal(await settled, "@1 fm\nA d\n");
  assert.equal(editor.changes, 0);
});

test("edits of one step are one undo step, however late the answers are", () => {
  const { editor, mirror } = editorWith("v0\n");
  for (let value = 1; value < 20; value++) {
    mirror.write(`v${value}\n`);
    if (value % 7 === 0) editor.deliver();
  }
  mirror.endStep();
  mirror.write("v99\n");
  editor.deliver();
  assert.equal(editor.text, "v99\n");
  assert.equal(editor.steps, 2);
});

test("a step without a change does not join the next one to the last", () => {
  const { editor, mirror } = editorWith("a\n");
  mirror.write("b\n");
  mirror.endStep();
  mirror.write("c\n");
  mirror.write("b\n");
  editor.deliver();
  mirror.write("d\n");
  editor.deliver();
  assert.equal(editor.steps, 2);
});

test("typing elsewhere is merged, before and after the edit", () => {
  const { editor, mirror } = editorWith("top\nv0\nend\n");
  mirror.write("top\nv1\nend\n");
  editor.set("top!\nv0\nend\n");
  editor.deliver();
  mirror.write("top!\nv2\nend\n");
  editor.set("top!\nv1\nend?\n");
  editor.deliver();
  assert.equal(editor.text, "top!\nv2\nend?\n");
  assert.equal(mirror.text, editor.text);
  assert.equal(editor.changes, 2);
});

test("typing in the same place wins", () => {
  const { editor, mirror } = editorWith("v0\n");
  mirror.write("v1\n");
  editor.set("v7\n");
  editor.deliver();
  assert.equal(editor.text, "v7\n");
  assert.equal(mirror.text, "v7\n");
});

test("an editor that refuses keeps its text", async () => {
  const { editor, mirror } = editorWith("v0\n");
  editor.isReadOnly = true;
  mirror.write("v1\n");
  editor.deliver();
  await mirror.settled();
  assert.equal(mirror.text, "v0\n");
  assert.equal(editor.changes, 1);
});

test("undoStep takes back the open step only", () => {
  const { editor, mirror } = editorWith("a\nend\n");
  mirror.write("b\nend\n");
  mirror.endStep();
  mirror.undoStep();
  mirror.write("c\nend\n");
  editor.deliver();
  mirror.undoStep();
  editor.deliver();
  assert.equal(editor.text, "b\nend\n");
});

test("undoStep keeps what was typed since", () => {
  const { editor, mirror } = editorWith("a\nend\n");
  mirror.write("b\nend\n");
  editor.deliver();
  editor.set("b\nend!\n");
  editor.deliver();
  mirror.undoStep();
  editor.deliver();
  assert.equal(editor.text, "a\nend!\n");
});

test("the texts agree in the end after any order of events", () => {
  let seed = 1;
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 300; round++) {
    const { editor, mirror } = editorWith("one\ntwo\nthree\nfour\n");
    const changed = (text: string) => {
      const at = random(text.length);
      return text.slice(0, at) + "xyz\n"[random(4)] + text.slice(at + random(3));
    };
    for (let i = 0; i < 40; i++) {
      const event = random(6);
      if (event < 2) mirror.write(changed(mirror.text));
      if (event === 2) editor.set(changed(editor.text));
      if (event === 3) editor.toEditor.shift()?.();
      if (event === 4) editor.toMirror.shift()?.();
      if (event === 5) random(2) ? mirror.endStep() : mirror.undoStep();
    }
    editor.deliver();
    assert.equal(mirror.text, editor.text, `round ${round}`);
  }
});
