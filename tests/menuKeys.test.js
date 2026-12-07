import { test } from "node:test";
import assert from "node:assert/strict";
import { menuTarget, openTarget } from "../js/menuKeys.js";

// usable[i]: Eintrag sichtbar und nicht gesperrt
const all = [true, true, true, true];

test("menuTarget: ArrowDown/ArrowUp move and wrap around", () => {
  assert.equal(menuTarget(all, 0, "ArrowDown"), 1);
  assert.equal(menuTarget(all, 3, "ArrowDown"), 0);
  assert.equal(menuTarget(all, 0, "ArrowUp"), 3);
  assert.equal(menuTarget(all, 2, "ArrowUp"), 1);
});

test("menuTarget: Home/End go to the first/last usable entry", () => {
  assert.equal(menuTarget(all, 2, "Home"), 0);
  assert.equal(menuTarget(all, 1, "End"), 3);
  assert.equal(menuTarget([false, true, true, false], 2, "Home"), 1);
  assert.equal(menuTarget([false, true, true, false], 1, "End"), 2);
});

test("menuTarget: skips hidden or disabled entries", () => {
  const u = [true, false, true, false];
  assert.equal(menuTarget(u, 0, "ArrowDown"), 2);
  assert.equal(menuTarget(u, 2, "ArrowDown"), 0);
  assert.equal(menuTarget(u, 0, "ArrowUp"), 2);
});

test("menuTarget: from no current entry (-1) ArrowDown takes the first, ArrowUp the last", () => {
  assert.equal(menuTarget(all, -1, "ArrowDown"), 0);
  assert.equal(menuTarget(all, -1, "ArrowUp"), 3);
});

test("menuTarget: other keys and empty menus → null", () => {
  assert.equal(menuTarget(all, 1, "Enter"), null);
  assert.equal(menuTarget(all, 1, "a"), null);
  assert.equal(menuTarget([], -1, "ArrowDown"), null);
  assert.equal(menuTarget([false, false], 0, "ArrowDown"), null);
  assert.equal(menuTarget([false, false], 0, "Home"), null);
});

test("openTarget: ArrowUp opens on the last entry, otherwise the checked entry or the first", () => {
  assert.equal(openTarget(all, "ArrowUp"), 3);
  assert.equal(openTarget(all, "ArrowDown"), 0);
  assert.equal(openTarget(all, "Enter"), 0);
  assert.equal(openTarget(all, "click", 2), 2);
  assert.equal(openTarget([false, true, true], "click", 0), 1); // markierter Eintrag versteckt → erster nutzbarer
  assert.equal(openTarget([false, false], "click"), null);
});
