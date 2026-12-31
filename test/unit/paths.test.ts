import assert from "node:assert/strict";
import { test } from "node:test";
import { commonFolder, isUnder, pathIn, smallDrive } from "../../src/panels/paths.ts";

/** Where the files go in the folder of an export. */
const placesOf = (...paths: string[]) => paths.map((path) => pathIn(commonFolder(paths), path));

test("finds the deepest folder of all files", () => {
  assert.equal(commonFolder(["/a/b/one.mml"]), "/a/b");
  assert.equal(commonFolder(["/a/b/one.mml", "/a/bc/two.mml"]), "/a");
  assert.equal(commonFolder(["/one.mml", "/a/two.mml"]), "/");
  assert.deepEqual(placesOf("/a/b/one.mml", "/a/c/two.mml"), ["b/one.mml", "c/two.mml"]);
});

test("keeps files of different drives apart", () => {
  assert.equal(commonFolder(["/c:/one.mml", "/c:/a/two.mml"]), "/c:");
  assert.deepEqual(placesOf("/c:/a/one.mml", "/d:/a/one.mml"), ["c/a/one.mml", "d/a/one.mml"]);
});

test("gives drive letters one case", () => {
  assert.equal(smallDrive("/D:/A/One.mml"), "/d:/A/One.mml");
  assert.equal(smallDrive("/D/One.mml"), "/D/One.mml");
});

test("tells a folder from one whose name starts alike", () => {
  assert(isUnder("/a/b", "/a/b") && isUnder("/a/b/one.mml", "/a/b") && isUnder("/a", "/"));
  assert(!isUnder("/a/bc/one.mml", "/a/b"));
});
