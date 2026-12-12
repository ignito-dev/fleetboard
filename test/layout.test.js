import assert from "node:assert/strict";
import { test } from "node:test";

import { planLayout, remoteThreadPage, threadPage } from "../public/layout.js";

test("a busy card keeps alerts in view and cycles on schedule across live updates", () => {
  const rows = ["approve", "input", "one", "two", "three"];
  const first = threadPage(rows, 2, 4, null, 500);
  assert.deepEqual(first.visible, ["approve", "input", "one", "two"]);
  assert.equal(first.pages, 2);
  const update = threadPage([...rows], 2, 4, first, 5500);
  assert.deepEqual(update, first);
  const second = threadPage(rows, 2, 4, update, 10500);
  assert.deepEqual(second.visible, ["approve", "input", "two", "three"]);
  assert.deepEqual(threadPage(rows, 2, 4, second, 20500).visible, first.visible);
});

test("every agent gets a turn even with more alerts than slots", () => {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8];
  for (let capacity = 1; capacity < rows.length; capacity++) {
    for (let attention = 0; attention <= rows.length; attention++) {
      const seen = new Set();
      let group = null;
      for (let i = 0; i < rows.length; i++) {
        group = threadPage(rows, attention, capacity, group, i * 10000);
        assert.equal(new Set(group.visible).size, capacity);
        for (const row of group.visible) seen.add(row);
        if (i + 1 === group.pages) break;
      }
      assert.deepEqual(seen, new Set(rows));
    }
  }
});

test("remote parents are headings above their own workers, including on later pages", () => {
  const a = { group: 1, title: "Same title" };
  const b = { group: 2, title: "Same title" };
  const threads = [
    { id: "alert", attention: true },
    { id: "one", delegatedBy: a },
    { id: "two", delegatedBy: b },
    { id: "nested", parentId: "one" },
    { id: "three", delegatedBy: a },
    { id: "four", delegatedBy: b },
    { id: "local" },
  ];
  const full = remoteThreadPage(threads, Infinity, null, 0);
  assert.deepEqual(full.visible.map(row => row.id ?? row.heading.group),
    ["alert", 1, "one", "nested", "three", 2, "two", "four", "local"]);
  for (let size = 1; size <= full.visible.length; size++) {
    const seen = new Set();
    let page = null;
    for (let turn = 0; turn < threads.length; turn++) {
      page = remoteThreadPage(threads, size, page, turn * 10000);
      assert.ok(page.visible.length <= size);
      if (size >= 3) assert.equal(page.visible[0].id, "alert");
      let parent;
      for (const [index, row] of page.visible.entries()) {
        if (row.heading) {
          parent = row.heading;
          assert.ok(page.visible[index + 1]?.id);
        } else {
          seen.add(row.id);
          if (size > 1 && row.delegatedBy) assert.equal(parent, row.delegatedBy);
          if (size > 1 && row.parentId) assert.equal(parent, a);
        }
      }
      if (turn + 1 === page.pages) break;
    }
    assert.deepEqual(seen, new Set(threads.map(row => row.id)));
  }
});

/** Paints every card onto a grid of cells and returns the cells, so holes and overlaps show. */
function paint(plan) {
  const cells = new Map();
  for (const [index, card] of plan.cards.entries()) {
    const [columnStart, columnSpan = 1] = card.column.split(" / span ").map(Number);
    const [rowStart, rowSpan = 1] = card.row.split(" / span ").map(Number);
    for (let row = rowStart; row < rowStart + rowSpan; row += 1) {
      for (let column = columnStart; column < columnStart + columnSpan; column += 1) {
        const key = `${row}:${column}`;
        assert.equal(cells.has(key), false, `cards ${cells.get(key)} and ${index} overlap at ${key}`);
        cells.set(key, index);
      }
    }
  }
  return cells;
}

test("every machine count fills a rectangle with no holes, with or without a primary", () => {
  for (let count = 1; count <= 16; count += 1) {
    for (let primary = -1; primary < count; primary += 1) {
      const plan = planLayout(count, primary);
      assert.equal(plan.cards.length, count);
      const cells = paint(plan);
      const rows = Math.max(...[...cells.keys()].map((key) => Number(key.split(":")[0])));
      const columns = Math.max(...[...cells.keys()].map((key) => Number(key.split(":")[1])));
      assert.equal(cells.size, rows * columns, `${count} machines, primary ${primary}: holes in the grid`);
      const width = plan.cards.reduce((sum, card) => sum + card.width * (card.row.includes("span") ? Number(card.row.split("span ")[1]) : 1), 0);
      assert.ok(Math.abs(width - rows) < 1e-9, `${count} machines, primary ${primary}: widths do not add up`);
    }
  }
});

test("the primary machine keeps its place in the list and gets the full height", () => {
  const plan = planLayout(5, 2);
  assert.deepEqual(plan.cards[2], { column: "1", row: "1 / span 2", width: 0.5, height: 1 });
  assert.equal(planLayout(4, 0).cards[0].row, "1 / span 3");
});

test("an odd count puts the wider cards first", () => {
  assert.deepEqual(planLayout(3).cards.map((card) => card.width), [1, 0.5, 0.5]);
  assert.deepEqual(planLayout(5).cards.map((card) => card.width), [0.5, 0.5, 1 / 3, 1 / 3, 1 / 3]);
});
