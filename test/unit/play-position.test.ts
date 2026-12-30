import assert from "node:assert/strict";
import { test } from "node:test";
import { PlayPosition } from "../../webview/play-position.ts";

test("moves evenly between uneven reports", () => {
  const position = new PlayPosition();
  const speed = 0.048;
  let reported = -1;
  let last = 0;
  for (let time = 0; time < 3000; time += 1) {
    const tick = Math.floor(time * speed);
    if (tick !== reported) position.report(time + (tick % 3) * 4, (reported = tick));
    if (time % 16 || time < 600) continue;
    const at = position.at(time);
    assert(Math.abs(at - time * speed) < 1.5, `${at} at ${time}`);
    if (last) assert(Math.abs(at - last - 16 * speed) < 0.25, `a step of ${at - last}`);
    last = at;
  }
});

test("a jump back starts anew, and no reports stop it", () => {
  const position = new PlayPosition();
  for (let i = 0; i < 40; i++) position.report(i * 20, i);
  position.report(800, 5);
  assert.equal(position.tick, 5);
  assert.equal(position.at(800), 5);
  position.report(820, 6);
  assert.equal(position.at(5000), position.at(9000));
  position.clear();
  assert.equal(position.at(0), 0);
});
