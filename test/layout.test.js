import assert from "node:assert/strict";
import { test } from "node:test";

import { planLayout } from "../public/layout.js";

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
