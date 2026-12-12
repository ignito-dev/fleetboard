// Where each machine's card goes. The grid always fills the screen, whatever the number of
// machines: rows hold different numbers of cards, and the cards in a row share its width.
// One machine can be the primary, which gets the left half and the full height.

const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
const lcm = (a, b) => (a * b) / gcd(a, b);

/** Attention rows come first. Leave at least one slot to cycle through the rest. */
export function threadPage(rows, attention, capacity, previous, now) {
  const pinned = Math.min(attention, capacity - 1);
  const size = capacity - pinned;
  const pages = Math.ceil((rows.length - pinned) / size);
  const advance = !previous || now >= previous.nextAt;
  const page = advance ? ((previous ? previous.page : -1) + 1) % pages : previous.page % pages;
  // Overlap the preceding page when the last group would leave empty slots.
  const start = Math.min(pinned + page * size, rows.length - size);
  const visible = rows.slice(0, pinned).concat(rows.slice(start, start + size));
  return { visible, pages, page, nextAt: advance ? now + 10000 : previous.nextAt };
}

// Parent headings exist only on the display. Charge one slot per family on each
// page where it appears, so a heading never gets stranded below the last worker.
export function remoteThreadPage(threads, capacity, previous, now) {
  const alerts = threads.filter(thread => thread.attention);
  if (capacity === 1) return threadPage(threads, alerts.length, capacity, previous, now);

  const byId = new Map(threads.map(thread => [thread.id, thread]));
  const origins = new Map();
  for (const thread of threads) {
    let root = thread;
    let depth = 0;
    while (root && root.parentId && depth++ < threads.length) root = byId.get(root.parentId);
    if (root && root.delegatedBy) origins.set(thread, root.delegatedBy);
  }

  function group(rows) {
    const families = new Map();
    for (const row of rows) {
      const origin = origins.get(row);
      const key = origin ? origin.group : row;
      if (!families.has(key)) families.set(key, origin ? [{ heading: origin }] : []);
      families.get(key).push(row);
    }
    return [].concat(...families.values());
  }

  if (capacity === Infinity) return { visible: group(threads) };

  // Reserve space for one more worker and its heading when pinning alerts.
  const pinned = [];
  for (const alert of alerts) {
    if (group(pinned.concat(alert)).length > capacity - 2) break;
    pinned.push(alert);
  }
  const pages = [];
  let pageRows = pinned.slice();
  const rest = group(threads.slice(pinned.length)).filter(row => !row.heading);
  for (const thread of rest) {
    if (group(pageRows.concat(thread)).length > capacity) {
      pages.push(group(pageRows));
      pageRows = pinned.slice();
    }
    pageRows.push(thread);
  }
  pages.push(group(pageRows));
  const rotation = threadPage(pages, 0, 1, previous, now);
  return { ...rotation, visible: rotation.visible[0] };
}

/** Splits `count` cards into rows of nearly equal size, the shorter rows first. */
function rowSizes(count, rows) {
  const base = Math.floor(count / rows);
  const larger = count % rows;
  return Array.from({ length: rows }, (_, row) => (row < rows - larger ? base : base + 1));
}

function rowsFor(count, columns) {
  return Math.max(1, Math.ceil(count / columns));
}

/**
 * @param {number} count how many machines
 * @param {number} primary index of the primary machine, or -1 for none
 * @returns {{ columns: string, cards: { column: string, row: string, width: number, height: number }[] }}
 *   `columns` is a grid-template-columns value; `width` and `height` are the card's share
 *   of the screen, which decides how much it can show.
 */
export function planLayout(count, primary = -1) {
  if (count <= 0) return { columns: "minmax(0, 1fr)", cards: [] };
  const hasPrimary = primary >= 0 && primary < count && count > 1;
  const others = hasPrimary ? count - 1 : count;

  // Wide cards read best, so at most two across until there are more than four.
  const across = hasPrimary ? (others <= 3 ? 1 : others <= 8 ? 2 : 3) : others <= 4 ? 2 : others <= 9 ? 3 : 4;
  const sizes = rowSizes(others, rowsFor(others, across));
  const tracks = sizes.reduce(lcm, 1);

  // With a primary the other cards share what is left: a bit under half in one column,
  // exactly half once they sit two or more across.
  const share = hasPrimary ? (across === 1 ? 0.45 : 0.5) : 1;
  const first = hasPrimary ? 2 : 1;
  const placed = [];
  sizes.forEach((size, row) => {
    const span = tracks / size;
    for (let slot = 0; slot < size; slot += 1) {
      placed.push({
        column: `${first + slot * span} / span ${span}`,
        row: `${row + 1}`,
        width: share / size,
        height: 1 / sizes.length,
      });
    }
  });

  if (!hasPrimary) {
    return { columns: `repeat(${tracks}, minmax(0, 1fr))`, cards: placed };
  }
  const weight = (share / tracks) / (1 - share);
  placed.splice(primary, 0, { column: "1", row: `1 / span ${sizes.length}`, width: 1 - share, height: 1 });
  return {
    columns: `minmax(0, 1fr) repeat(${tracks}, minmax(0, ${+weight.toFixed(4)}fr))`,
    cards: placed,
  };
}
