// A fast drop-in for makefun-diff 1.0.0: run(input) returns exactly the patch
// makefun-diff returns for { old, new }, two texts, as one JSON string.
//
// The algorithm is Myers's greedy search, re-implemented to match makefun-diff's
// rule exactly, not just to produce a shortest script:
//   - lines are cut after every "\n" (a "\r" is part of its line); a last line
//     with no "\n" is a line too; two lines are equal only when they are the
//     same code units, newline or its absence included;
//   - the common prefix is kept, then the common suffix of what is left;
//   - between them, the greedy search keeps, on each diagonal, the path that
//     reaches furthest into the old text, and when a deletion and an insertion
//     reach the same point it takes the deletion's; it never moves past either
//     text's end, prunes no edge diagonal, and follows every run of equal lines
//     as far as it goes; the first path to reach both ends is the script.
// The patch is then built exactly as makefun-diff builds it: one header line,
// hunks of up to 3 kept lines around each change run, runs at most 6 kept lines
// apart sharing a hunk, deletions before insertions in a run, and a "%" line
// after a line that ends its text with no newline.
//
// Speed comes from what the reference spends its time on, not from a different
// answer: lines are interned to small integer ids once (so every comparison in
// the search is one integer compare), the search keeps its furthest-x table in
// a single Int32Array with one snapshot per edit depth for the backtrack (no
// object per step, no linked list of path components), and the patch is built
// with plain array pushes and one join. Nothing is cached between cases: each
// case is answered alone from its own input.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** How many kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/**
 * make.fun's own patch of two texts: the header line, then each hunk's header
 * and its lines. Lines come from the tokeniser below, each with its "\n" when
 * the text gave it one.
 */
function diffPatch(oldText, newText) {
  // Tokenise both texts, interning every line to a small integer id. A line's
  // identity is its text plus whether it ends in "\n", so the two maps below
  // keep those apart; equal ids mean equal lines, newline included.
  const mapNL = new Map();
  const mapNoNL = new Map();
  let nextId = 0;
  const tokenize = (text) => {
    const parts = text.split('\n');
    // A trailing empty part means the text ends with "\n": it is no line.
    if (parts[parts.length - 1] === '') parts.pop();
    const n = parts.length;
    const endsNL = text.endsWith('\n');
    const ids = new Int32Array(n);
    const strs = new Array(n);
    for (let i = 0; i < n; i++) {
      const hasNL = endsNL || i < n - 1;
      const map = hasNL ? mapNL : mapNoNL;
      const part = parts[i];
      let id = map.get(part);
      if (id === undefined) {
        id = nextId++;
        map.set(part, id);
      }
      ids[i] = id;
      strs[i] = hasNL ? part + '\n' : part;
    }
    return { ids, strs, n };
  };
  const A = tokenize(oldText);
  const B = tokenize(newText);
  const a = A.ids;
  const b = B.ids;
  const n = A.n;
  const m = B.n;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const middle = myersRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  for (let i = 0; i < middle.length; i++) runs.push(middle[i]);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let ri = 0; ri < runs.length; ri++) {
    const r = runs[ri];
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let ci = 0; ci < changes.length; ci++) {
    const c = changes[ci];
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const aStrs = A.strs;
  const bStrs = B.strs;
  // A line as the patch writes it: its op, the line, a newline, and "%" on a
  // line of its own when the line had no newline. The last character of a
  // stored line is "\n" exactly when the line had one.
  const writeLine = (op, line) =>
    line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(writeLine('=', aStrs[at]));
      for (let i = 0; i < c.dels; i++) out.push(writeLine('-', aStrs[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(writeLine('+', bStrs[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(writeLine('=', aStrs[at]));
  }
  return out.join('');
}

/**
 * The runs of the edit script of a[ax0..ax1) into b[bx0..bx1): [{ kind, count }]
 * in order, by the header's rule. Positions are counts of lines consumed, so a
 * point is (x, y) with diagonal k = x - y; V[k] is the furthest x reached on
 * that diagonal. The forward pass keeps one snapshot of V per edit depth for
 * the backtrack; a diagonal never reached at a depth reads as -1.
 */
function myersRuns(a, b, ax0, ax1, bx0, bx1) {
  const N = ax1 - ax0;
  const M = bx1 - bx0;
  if (N === 0 && M === 0) return [];
  const maxD = N + M;
  const off = maxD + 1;
  const V = new Int32Array(2 * maxD + 3).fill(-1);
  const trace = [];

  // Depth 0: the snake from the first lines.
  let x = 0;
  while (x < N && x < M && a[ax0 + x] === b[bx0 + x]) x++;
  V[off] = x;
  trace.push(Int32Array.of(x));
  if (x >= N && x >= M) return [];

  let D = -1;
  for (let d = 1; d <= maxD; d++) {
    const snap = new Int32Array(d + 1);
    let done = false;
    // vRight carries V[k+1] from depth d-1; vDown, V[k-1], is the previous
    // iteration's vRight, so each step reads the table once. It starts as
    // V[-d-1], never written at depth d-1, hence -1: the first diagonal's
    // deletion predecessor does not exist.
    let vRight = V[off - d - 1];
    for (let k = -d, si = 0; k <= d; k += 2, si++) {
      const vDown = vRight;
      vRight = V[off + k + 1];
      // A deletion is a candidate only while an old line is left to delete;
      // an insertion only while a new line is left to insert. A candidate's
      // reach into the old text is vDown + 1 for a deletion, vRight for an
      // insertion; the deletion wins when both reach one point.
      const delValid = vDown !== -1 && vDown < N;
      const insValid = vRight !== -1 && vRight - (k + 1) < M;
      if (!delValid && !insValid) {
        snap[si] = -1;
        V[off + k] = -1;
        continue;
      }
      const xDel = delValid ? vDown + 1 : -2;
      const xIns = insValid ? vRight : -2;
      let xx = xDel >= xIns ? xDel : xIns;
      let y = xx - k;
      while (xx < N && y < M && a[ax0 + xx] === b[bx0 + y]) {
        xx++;
        y++;
      }
      snap[si] = xx;
      V[off + k] = xx;
      if (xx >= N && y >= M) {
        D = d;
        done = true;
        break;
      }
    }
    trace.push(snap);
    if (done) break;
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (N, M): at each depth the step into the current point is
  // the same choice the forward pass made, read off the previous depth's
  // table, and the stretch from the step's landing point to the current point
  // is the snake it followed, all kept lines.
  const rev = [];
  let cx = N;
  let cy = M;
  for (let d = D; d >= 1; d--) {
    const k = cx - cy;
    const prev = trace[d - 1];
    const dm1 = d - 1;
    const vDown = k - 1 < -dm1 || k - 1 > dm1 ? -1 : prev[(k - 1 + dm1) >> 1];
    const vRight = k + 1 < -dm1 || k + 1 > dm1 ? -1 : prev[(k + 1 + dm1) >> 1];
    const delValid = vDown !== -1 && vDown < N;
    const insValid = vRight !== -1 && vRight - (k + 1) < M;
    const xDel = delValid ? vDown + 1 : -2;
    const xIns = insValid ? vRight : -2;
    const isDel = xDel >= xIns;
    let px;
    if (isDel) px = xDel;
    else px = xIns;
    const keep = cx - px;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    if (isDel) {
      rev.push({ kind: DELETE, count: 1 });
      cx = vDown;
      cy = vDown - (k - 1);
    } else {
      rev.push({ kind: INSERT, count: 1 });
      cx = vRight;
      cy = vRight - (k + 1);
    }
  }
  if (cx > 0) rev.push({ kind: KEEP, count: cx });

  // Reverse and coalesce adjacent runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}
