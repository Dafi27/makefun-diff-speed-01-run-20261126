// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the patch
// makefun-diff 1.0.0 returns for { old, new }, two texts, as one JSON string.
//
// How it stays identical: lines are cut after every "\n" (the only separator; a
// "\r" is part of its line) and a last line with no "\n" is a line too. The common
// prefix of lines is kept, then the common suffix of the lines left. Between them
// runs Myers's greedy search from the first lines: for d = 0, 1, 2, ... edits and
// each diagonal k = x - y from -d to d in steps of 2, the furthest point a path of
// d edits reaches on k is either one old line past the furthest (d-1)-point on
// diagonal k - 1 (a deletion) or one new line past the furthest (d-1)-point on
// diagonal k + 1 (an insertion), whichever lies further into the old text, and the
// deletion when both reach the same point; a move past the end of either text is
// no candidate, and no edge diagonal is pruned. From that point the path follows
// every run of lines equal in both as far as it goes; the first path to reach both
// ends is the script. The patch is then built exactly as makefun-diff builds it:
// a first line "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then
// each hunk's "@ os ol ns nl" line and one line per line it covers ("=" kept,
// "-" deleted, "+" inserted); each run of changes lists its deletions before its
// insertions and shows up to 3 kept lines before and after it, and two runs at
// most 6 kept lines apart share a hunk. A line that ends its text with no newline
// is written with one and followed by a line "%". Identical texts are the first
// line alone.
//
// How it is faster: the reference keeps every candidate path as a linked list of
// components and allocates a new path object per (d, k) step. This module instead
// interns every distinct line to a small integer id (one shared table for both
// texts, so a line comparison is one integer comparison), keeps Myers's furthest
// points in one flat Int32Array of per-d snapshots, and rebuilds the script by
// walking those snapshots backwards with the same tie-break. No path objects are
// allocated in the search at all.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * Split a text into its lines (each with its "\n", the last one without when the
 * text does not end in one) and intern each distinct line to an integer id in the
 * shared table, returning the line ids in order. `uniq` collects the distinct
 * line strings by id, for writing the patch back out.
 */
function internLines(text, table, uniq, out) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  let count = 0;
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    let id = table.get(line);
    if (id === undefined) {
      id = uniq.length;
      table.set(line, id);
      uniq.push(line);
    }
    out[count++] = id;
  }
  if (parts[last] !== '') {
    const line = parts[last];
    let id = table.get(line);
    if (id === undefined) {
      id = uniq.length;
      table.set(line, id);
      uniq.push(line);
    }
    out[count++] = id;
  }
  return count;
}

/**
 * The runs of the edit script of the middle lines a[alo .. ahi) into
 * b[blo .. bhi): [{ kind, count }] in order, KEEP / DELETE / INSERT, following
 * the greedy rule in the header comment. The caller has already trimmed the
 * common prefix and suffix, so the middle is never empty of work to do unless
 * both sides are empty (then the script is empty).
 */
function editRuns(a, alo, ahi, b, blo, bhi) {
  const n = ahi - alo;
  const m = bhi - blo;
  const A = a.subarray(alo, ahi);
  const B = b.subarray(blo, bhi);
  // Myers's furthest x per diagonal, kept in a working array indexed by k + off
  // and copied into one flat snapshot per d (snapshot d holds d + 1 entries,
  // k = -d, -d + 2, ..., d, starting at base d * (d + 1) / 2); an entry is the
  // furthest old lines consumed on that diagonal, or -1 when the diagonal is
  // unreachable at that d. The snapshots are what the backwards walk reads.
  const off = n + m + 2;
  const v = new Int32Array(2 * off + 1).fill(-1);
  let cap = 2048;
  let snap = new Int32Array(((cap + 1) * (cap + 2)) / 2);
  const grow = (d) => {
    const need = ((d + 1) * (d + 2)) / 2;
    if (need <= snap.length) return;
    let next = snap.length;
    while (next < need) next *= 2;
    const grown = new Int32Array(next);
    grown.set(snap);
    snap = grown;
  };

  // One (d, k) step: extend the furthest (d - 1)-point on k - 1 by a deletion or
  // on k + 1 by an insertion, whichever lies further into the old text, the
  // deletion on a tie (a move past either text's end is no candidate), then
  // follow every run of equal lines as far as it goes. Returns the new x, or -1
  // when the diagonal is unreachable.
  const step = (d, k, vm, vp) => {
    const canDel = vm >= 0 && vm < n;
    const canIns = vp >= 0 && vp - k - 1 < m;
    let nx;
    if (canDel && (!canIns || vm + 1 >= vp)) nx = vm + 1;
    else if (canIns) nx = vp;
    else return -1;
    let ny = nx - k;
    while (nx < n && ny < m && A[nx] === B[ny]) {
      nx++;
      ny++;
    }
    return nx;
  };

  // d = 0: the snake from the first lines.
  let x = 0;
  let y = 0;
  while (x < n && y < m && A[x] === B[y]) {
    x++;
    y++;
  }
  v[off] = x;
  snap[0] = x;
  let dEnd = 0;
  let kEnd = 0;
  if (x < n || y < m) {
    let found = false;
    for (let d = 1; d <= n + m && !found; d++) {
      grow(d);
      const curBase = (d * (d + 1)) / 2;
      // k = -d: only the insertion from k + 1 can reach it. k = d: only the
      // deletion from k - 1. The diagonals between them have both neighbours.
      let nx = step(d, -d, -1, v[off - d + 1]);
      v[off - d] = nx;
      snap[curBase] = nx;
      if (nx === n && nx + d === m) {
        dEnd = d;
        kEnd = -d;
        found = true;
        break;
      }
      for (let k = -d + 2, j = 1; k < d; k += 2, j++) {
        nx = step(d, k, v[off + k - 1], v[off + k + 1]);
        v[off + k] = nx;
        snap[curBase + j] = nx;
        if (nx === n && nx - k === m) {
          dEnd = d;
          kEnd = k;
          found = true;
          break;
        }
      }
      if (found) break;
      nx = step(d, d, v[off + d - 1], -1);
      v[off + d] = nx;
      snap[curBase + d] = nx;
      if (nx === n && nx - d === m) {
        dEnd = d;
        kEnd = d;
        found = true;
      }
    }
    if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Walk the snapshots backwards from (dEnd, kEnd), re-deciding each step with
  // the same rule, and collect the runs in reverse.
  const rev = [];
  let d = dEnd;
  let k = kEnd;
  while (d > 0) {
    const curBase = (d * (d + 1)) / 2;
    const prevBase = ((d - 1) * d) / 2;
    const xEnd = snap[curBase + ((k + d) >> 1)];
    const vm = k === -d ? -1 : snap[prevBase + ((k + d - 2) >> 1)];
    const vp = k === d ? -1 : snap[prevBase + ((k + d) >> 1)];
    const canDel = vm >= 0 && vm < n;
    const canIns = vp >= 0 && vp - k - 1 < m;
    let del;
    let xAfter;
    if (canDel && (!canIns || vm + 1 >= vp)) {
      del = true;
      xAfter = vm + 1;
      k = k - 1;
    } else {
      del = false;
      xAfter = vp;
      k = k + 1;
    }
    const snake = xEnd - xAfter;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([del ? DELETE : INSERT, 1]);
    d--;
  }
  if (snap[0] > 0) rev.push([KEEP, snap[0]]);

  // Reverse, merging runs of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const [kind, count] = rev[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const table = new Map();
  const uniq = [];
  const aIds = new Int32Array(input.old.split('\n').length);
  const bIds = new Int32Array(input.new.split('\n').length);
  const n = internLines(input.old, table, uniq, aIds);
  const m = internLines(input.new, table, uniq, bIds);
  const a = aIds.subarray(0, n);
  const b = bIds.subarray(0, m);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  if (n - prefix - suffix > 0 || m - prefix - suffix > 0) {
    runs.push(...editRuns(a, prefix, n - suffix, b, prefix, m - suffix));
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].kind === runs[i - 1].kind) {
      runs[i - 1].count += runs[i].count;
      runs.splice(i, 1);
      i--;
    }
  }

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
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
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', uniq[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', uniq[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', uniq[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', uniq[a[at]]));
  }
  return out.join('');
}
