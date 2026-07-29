/**
 * Voice layout for two-voice drum tabs.
 *
 * Songsterr never attaches stems to note heads. It draws the rhythm as a block
 * of stems and beams below the staff, joined to the heads by plain leader lines.
 * One voice gets one block; two voices get two, stacked, and BOTH beamed along
 * their lower edge:
 *
 *      staff            y   0 .. 48
 *      block 1          y  62 .. 80    beam along y78    <- both closed at the
 *      block 2          y  87 ..105    beam along y103      bottom, which reads
 *                                                           wrong for voice 1
 *
 * Conventional notation puts the upper voice above the staff with its beam on
 * top. So there are two rules, and no tuning constants:
 *
 *   - voice 2 drops into block 1 — the slot a single-voice tab uses — and is
 *     otherwise left exactly as Songsterr drew it;
 *   - voice 1 becomes its mirror image through the staff. Reflecting block 1
 *     lands it at y-32..-14, which flips it so the beam caps the block and puts
 *     that beam exactly as far above the top line as voice 2's sits below the
 *     bottom one. Symmetric by construction.
 *
 *      voice 1 beam     y -32 .. -30    ─┐ block 1,
 *      voice 1 stems     │ │ │           │ mirrored
 *      note heads        ✕ ✕ ✕          ─┘
 *      staff            y   0 .. 48
 *      note heads        ● ● ●
 *      leaders           │ │ │
 *      voice 2 block    y  62 .. 80     beam along y78
 *
 * Only measures that really do carry two voices are touched, so a single-voice
 * tab keeps Songsterr's original look.
 *
 * Pure logic (no DOM); content.js supplies the barlines and note-head boxes.
 */

const STAFF = { top: 0, bottom: 35 };
const BLOCK = { top: 62, bottom: 80 };   // where Songsterr draws the first voice
const SECOND = { top: 87, bottom: 105 }; // ...and the second
const ROWS = [BLOCK, SECOND];
const ROW_SLACK = 1;      // px tolerance when deciding which block a subpath sits in
const BEAM_THICKNESS = 2; // px; a thinner bar is a grace note's, drawn at reduced scale

/** Reflect a y through the staff. This is the whole of voice 1's placement. */
function mirror(y) {
  return STAFF.top + STAFF.bottom - y;
}

/** Mirror `v` inside the span [lo, hi]. */
function reflect(lo, hi, v) {
  return lo + hi - v;
}

/** Block 1 mirrored: where voice 1 ends up. */
const LIFTED = { top: mirror(BLOCK.bottom), bottom: mirror(BLOCK.top) };

// The subpath shapes a rhythm block is built from, plus the leader lines running
// from each note head down past the staff. Anything matching none of these is
// passed through untouched.
const STEM_RE = /^M(-?[\d.]+),(-?[\d.]+)v(-?[\d.]+)$/;                        // M x,y v h
const BEAM_RE = /^M(-?[\d.]+),(-?[\d.]+)v(-?[\d.]+)h(-?[\d.]+)v(-?[\d.]+)z$/; // M x,y v t h w v-t z
const LEAD_RE = /^M (-?[\d.]+) (-?[\d.]+) L (-?[\d.]+) (-?[\d.]+)$/;          // M x y L x y2

function splitSubpaths(d) {
  return d.trim().split(/(?=[Mm])/).map((s) => s.trim()).filter(Boolean);
}

/** Trim float noise so rewritten coordinates stay as short as the originals. */
function fmt(n) {
  const r = Math.round(n * 1000) / 1000;
  return String(r === 0 ? 0 : r);
}

const stemAt = (x, top, height) => `M${fmt(x)},${fmt(top)}v${fmt(height)}`;
const beamAt = (x, top, height, w) => `M${fmt(x)},${fmt(top)}v${fmt(height)}h${fmt(w)}v${fmt(-height)}z`;
const lineAt = (x, from, to) => `M ${fmt(x)} ${fmt(from)} L ${fmt(x)} ${fmt(to)}`;

/** Recognise a stem, beam or leader subpath; null for anything else. */
function shapeOf(sub) {
  let m = STEM_RE.exec(sub);
  if (m) {
    const x = +m[1], y = +m[2], h = +m[3];
    return { kind: 'stem', x, ymin: Math.min(y, y + h), ymax: Math.max(y, y + h) };
  }
  m = BEAM_RE.exec(sub);
  if (m) {
    const x = +m[1], y = +m[2], t = +m[3], w = +m[4], back = +m[5];
    if (t + back !== 0) return null; // not a closed rectangle; leave it alone
    return { kind: 'beam', x, ymin: Math.min(y, y + t), ymax: Math.max(y, y + t), w };
  }
  m = LEAD_RE.exec(sub);
  if (m && m[1] === m[3]) {
    const x = +m[1], head = +m[2], tail = +m[4];
    return { kind: 'leader', x, head, tail, ymin: Math.min(head, tail), ymax: Math.max(head, tail) };
  }
  return null;
}

/**
 * Index of the rhythm block a shape belongs to, or -1.
 *
 * Only the block *tops* are fixed. Songsterr grows a block downward when a
 * measure needs another beam level — a grace note pushes block 2 from y87..105
 * to y87..110 — so a shape is placed by where it starts, not by fitting it
 * inside a hard-coded height.
 */
function rowOf(shape) {
  if (!shape || shape.kind === 'leader') return -1;
  for (let r = ROWS.length - 1; r >= 0; r -= 1) {
    if (shape.ymin >= ROWS[r].top - ROW_SLACK) return r;
  }
  return -1;
}

/**
 * Grace notes ("before notes") are drawn at reduced scale inside a block: their
 * beams are thinner than the standard 2px and their stems stop short of the
 * block's bottom edge. They belong to a voice but aren't part of its rhythm, and
 * they're passed through untouched rather than being moved with it.
 */
function isGraceMark(shape, blockBottom) {
  return shape.kind === 'beam'
    ? shape.ymax - shape.ymin < BEAM_THICKNESS - 0.01
    : shape.ymax < blockBottom - 0.5;
}

/** Re-emit a stem or beam with its top edge at `top`. */
function place(shape, top, x = shape.x, w = shape.w) {
  const height = shape.ymax - shape.ymin;
  return shape.kind === 'beam' ? beamAt(x, top, height, w) : stemAt(x, top, height);
}

/** The note head a leader is anchored in: tightest box containing its anchor. */
function headBoxFor(heads, x, head) {
  let best = null;
  for (const b of heads) {
    if (x < b.xmin - 1 || x > b.xmax + 1) continue;
    if (head < b.ymin - 2 || head > b.ymax + 2) continue;
    if (!best || b.ymax - b.ymin < best.ymax - best.ymin) best = b; // tightest fit wins
  }
  return best;
}

/** Measure number for an x, given the barline positions (ascending). */
function measureOf(x, barlines) {
  let i = 0;
  while (i < barlines.length && barlines[i] <= x) i += 1;
  return i;
}

/** True when this voice path draws a second rhythm block anywhere. */
function hasSecondVoice(d) {
  return splitSubpaths(d).some((sub) => rowOf(shapeOf(sub)) === 1);
}

/**
 * Mirror voice 1 above the staff and bring voice 2 up into the slot it leaves.
 *
 * @param {string} d                the voice path's `d`
 * @param {object} [opts]
 * @param {number[]} opts.barlines  ascending barline x positions; [] treats the
 *                                  whole path as a single measure
 * @param {Array} opts.heads        note-head boxes, so stems can be anchored onto
 *                                  the heads rather than through them
 * @returns {string|null} the rewritten `d`, or null when nothing needed changing
 */
function flipVoiceOne(d, opts = {}) {
  const barlines = opts.barlines || [];
  const heads = opts.heads || [];

  const subs = splitSubpaths(d);
  const shapes = subs.map(shapeOf);
  const rows = shapes.map(rowOf);

  // Which columns each voice occupies, and which measures hold both blocks where
  // Songsterr draws them. Requiring *both* is what makes this a no-op on its own
  // output: once voice 1 has been mirrored out of y62..80 its measures no longer
  // qualify, so a second pass can't mistake its leaders for voice 2's.
  // How far down each block actually reaches. Songsterr sizes a block to the
  // beam levels it needs, so this is read from the shapes rather than assumed.
  const blockBottom = ROWS.map((row, r) => shapes
    .reduce((lo, sh, i) => (rows[i] === r ? Math.max(lo, sh.ymax) : lo), row.bottom));

  // Grace notes sit inside a block but aren't part of its rhythm; keep their
  // columns out of the voice bookkeeping so nothing downstream moves them.
  const graceXs = new Set();
  for (let i = 0; i < subs.length; i += 1) {
    if (rows[i] !== -1 && isGraceMark(shapes[i], blockBottom[rows[i]])) graceXs.add(shapes[i].x);
  }
  const isGrace = (i) => rows[i] !== -1 && isGraceMark(shapes[i], blockBottom[rows[i]]);

  const inMeasure = [new Set(), new Set()];
  const stemXs = [new Set(), new Set()];
  for (let i = 0; i < subs.length; i += 1) {
    if (rows[i] === -1 || isGrace(i)) continue;
    stemXs[rows[i]].add(shapes[i].x);
    inMeasure[rows[i]].add(measureOf(shapes[i].x, barlines));
  }
  const dual = new Set([...inMeasure[1]].filter((mi) => inMeasure[0].has(mi)));
  if (!dual.size) return null;

  const inDual = (x) => dual.has(measureOf(x, barlines));

  /**
   * Does this leader hang off a voice-1 note? Its column must carry a voice-1
   * stem, and where both voices share the column the upper note is voice 1's —
   * voice 1 being the upper part, its notes sit above the staff.
   */
  const isVoiceOne = (shape) => stemXs[0].has(shape.x)
    && (!stemXs[1].has(shape.x) || shape.head < STAFF.top);

  // Leaders per column, collected up front: the block shapes are drawn before
  // the leaders, and placing a stem needs to know which head it will meet.
  const leadersAt = new Map();
  for (const shape of shapes) {
    if (!shape || shape.kind !== 'leader' || !inDual(shape.x)) continue;
    if (!leadersAt.has(shape.x)) leadersAt.set(shape.x, []);
    leadersAt.get(shape.x).push(shape);
  }

  // Where each voice-1 stem goes, and how far it runs.
  //
  // Songsterr anchors leaders at the head's bottom-left, because its stems always
  // point down. Voice 1's now point up, so each column is reflected inside the
  // heads it serves: sideways to the far side of the cluster, and downward to the
  // lowest head's top edge. Reflecting the *cluster* rather than one head matters
  // for chords — Songsterr offsets notes a second apart to either side of the
  // stem, and only the cluster reflection keeps the stem touching both. Taking
  // the lowest head means every note of a chord meets the one stem.
  const column = new Map();
  for (const [x, ls] of leadersAt) {
    if (!stemXs[0].has(x)) continue;
    const mine = ls.filter(isVoiceOne);
    const anchors = (mine.length ? mine : ls)  // shared head: the one leader there
      .map((l) => ({ head: l.head, box: headBoxFor(heads, x, l.head) }))
      .filter((a) => a.box);
    if (!anchors.length) continue;
    column.set(x, {
      dx: reflect(Math.min(...anchors.map((a) => a.box.xmin)),
        Math.max(...anchors.map((a) => a.box.xmax)), x) - x,
      end: Math.max(...anchors.map((a) => reflect(a.box.ymin, a.box.ymax, a.head))),
    });
  }
  // A rest has a stem but no head to measure against; any column's shift will do,
  // since they differ only by the odd half-pixel of note-head width.
  const spare = column.size ? [...column.values()][0].dx : 0;
  const dxAt = (x) => (column.has(x) ? column.get(x).dx : spare);

  /** Voice 1: mirrored, carried right of its heads, and run down to meet them. */
  const raise = (shape) => {
    const top = mirror(shape.ymax);
    const x = shape.x + dxAt(shape.x);
    if (shape.kind === 'beam') {
      // A beam spans stem to stem, so each end follows its own column; a
      // beamlet's far end is a stub and simply travels with its stem.
      const far = shape.x + shape.w;
      const farX = far + (stemXs[0].has(far) ? dxAt(far) : dxAt(shape.x));
      return place(shape, top, x, farX - x);
    }
    // The mirrored block ends below the note heads, so a stem runs to its own
    // head instead of keeping Songsterr's fixed length. A rest has no head.
    const end = column.has(shape.x) ? column.get(shape.x).end : mirror(shape.ymin);
    return stemAt(x, Math.min(top, end), Math.abs(end - top));
  };

  const drop = BLOCK.top - SECOND.top; // voice 2 into the slot voice 1 vacated

  let changed = false;
  const out = subs.map((sub, i) => {
    const shape = shapes[i];
    if (!shape || !inDual(shape.x)) return sub;
    // A grace note's mark, and the leader to its little head, stay exactly as
    // Songsterr drew them.
    if (isGrace(i) || graceXs.has(shape.x)) return sub;

    let next = sub;
    if (rows[i] === 0) {
      next = raise(shape);
    } else if (rows[i] === 1) {
      next = place(shape, shape.ymin + drop);
    } else if (shape.kind === 'leader') {
      // Voice 1's stem reaches its head by itself now, so its leader — which
      // still carries the old bottom-left anchor — is redundant. Dropping it is
      // also what lets a head shared by both voices take a stem from each.
      if (isVoiceOne(shape)) next = null;
      // Voice 2's stops short of its block; run it down to close the gap.
      else if (stemXs[1].has(shape.x)) next = lineAt(shape.x, shape.head, BLOCK.top);
    }
    if (next !== sub) changed = true;
    return next;
  });

  return changed ? out.filter((s) => s !== null).join(' ') : null;
}

const voicesApi = {
  STAFF, BLOCK, SECOND, ROWS, LIFTED,
  mirror, reflect, splitSubpaths, shapeOf, rowOf, place, headBoxFor, measureOf,
  hasSecondVoice, flipVoiceOne,
};
if (typeof module !== 'undefined' && module.exports) module.exports = voicesApi;
if (typeof window !== 'undefined') window.DrumVoices = voicesApi;
