/**
 * Songsterr drum note-head recolor — content script.
 *
 * Two independent passes:
 *
 * 1. Note heads. Finds every `path[class$="_vDrum"]` (one per measure),
 *    identifies the heads against the bundled reference/config, and replaces
 *    each white path with one path per configured color (plus a residual white
 *    path for everything unmatched or left uncolored).
 * 2. Voice direction. Finds every `path[class$="_voice"]` (one per system) and,
 *    where a measure carries two voices, lifts voice 1 above the staff with its
 *    beam on top — growing the system to make room when Songsterr didn't leave
 *    any — so the two voices read the conventional way round.
 *
 * Re-runs on DOM mutations because Songsterr re-renders rows on scroll/zoom.
 */
(async function () {
  'use strict';

  const ID = window.DrumIdentifier;
  const RC = window.DrumRecolor;
  const VC = window.DrumVoices;
  if (!ID || !RC || !VC) {
    console.warn('[drum-recolor] dependencies not loaded');
    return;
  }

  const ext = typeof browser !== 'undefined' ? browser : chrome;
  let reference;
  try {
    reference = await fetch(ext.runtime.getURL('reference.json')).then((r) => r.json());
  } catch (e) {
    console.warn('[drum-recolor] could not load reference.json', e);
    return;
  }

  const refIndex = ID.buildReferenceIndex(reference);
  const PROCESSED = 'data-vdrum-recolored';

  function applyPlan(pathEl, plan) {
    const parent = pathEl.parentNode;
    if (!parent) return;
    let anchor = pathEl;
    plan.groups.forEach((grp, i) => {
      let el;
      if (i === 0) {
        el = pathEl; // reuse the original element for the first group
      } else {
        el = pathEl.cloneNode(false);
        el.removeAttribute('data-notes-measure'); // avoid duplicate measure markers
        parent.insertBefore(el, anchor.nextSibling);
      }
      el.setAttribute('d', grp.d);
      if (grp.color == null) {
        el.style.removeProperty('fill'); // stays white via its CSS class
      } else {
        el.style.setProperty('fill', grp.color, 'important');
      }
      el.setAttribute(PROCESSED, grp.color == null ? 'white' : grp.color);
      anchor = el;
    });
  }

  function processPath(pathEl) {
    if (pathEl.hasAttribute(PROCESSED)) return;
    const d = pathEl.getAttribute('d');
    if (!d) return;
    let plan;
    try {
      const result = ID.identifyNotes(d, refIndex);
      plan = RC.planRecolor(d, result);
    } catch (e) {
      console.warn('[drum-recolor] failed on a measure', e);
      pathEl.setAttribute(PROCESSED, 'error');
      return;
    }
    if (!plan.changed) {
      pathEl.setAttribute(PROCESSED, 'white'); // nothing to color; mark done
      return;
    }
    applyPlan(pathEl, plan);
  }

  // --- voice direction -----------------------------------------------------

  // The staff lines and barlines share one path per system; barlines are the
  // full-height verticals in it, and they tell us where each measure starts.
  const STAFF_HEIGHT = 40;  // px: a vertical shorter than this isn't a barline
  const EDGE_MARGIN = 4;    // px left between the lifted block and the system's top
  const TEXT_ASCENT = 12;   // px assumed above a <text> baseline
  const MARKER_GAP = 4;     // px left between a section marker and the beam
  const BEAM_BAND = 8;      // px from the beam's top edge down past the secondary beam
  const BARLINE_RE = /^M\s*(-?[\d.]+),\s*(-?[\d.]+)v(-?[\d.]+)$/;
  const TRANSLATE_RE = /translate\(\s*(-?[\d.]+)[,\s]+(-?[\d.]+)\s*\)/;

  function barlineXs(line) {
    const xs = new Set();
    line.querySelectorAll('path[class$="_strings"]').forEach((p) => {
      for (const sub of VC.splitSubpaths(p.getAttribute('d') || '')) {
        const m = BARLINE_RE.exec(sub);
        if (m && Math.abs(Number(m[3])) >= STAFF_HEIGHT) xs.add(Number(m[1]));
      }
    });
    return [...xs].sort((a, b) => a - b);
  }

  /** The box of every note-head contour in a system, for anchoring stems. */
  function headBoxes(line) {
    const heads = [];
    line.querySelectorAll('path[class$="_vDrum"]').forEach((p) => {
      const d = p.getAttribute('d');
      if (!d) return;
      for (const piece of ID.parsePathPieces(d)) heads.push(piece.bbox);
    });
    return heads;
  }

  /** The group that positions a track's staff within its system. */
  function staffGroup(line) {
    return line.querySelector(':scope > g[transform]');
  }

  /**
   * Voice 1's beam sits in the band Songsterr reserves for section markers
   * ("Main Riff", "Verse"), and would otherwise be drawn straight through them.
   * Lift any label that overlaps it clear of the beam, and report how high the
   * system now has to reach. Idempotent: a label already moved no longer
   * overlaps, so it stays put.
   */
  function liftLabels(line) {
    const beam = VC.LIFTED.top;
    let top = beam;
    line.querySelectorAll('text').forEach((t) => {
      const y = Number(t.getAttribute('y'));
      if (!Number.isFinite(y)) return;
      if (y <= beam || y - TEXT_ASCENT >= beam + BEAM_BAND) return;
      t.setAttribute('y', String(beam - MARKER_GAP));
      top = Math.min(top, beam - MARKER_GAP - TEXT_ASCENT);
    });
    return top;
  }

  /**
   * Songsterr sizes each system to exactly fit what it drew, so a tab that left
   * little room above the staff may not have space for the mirrored voice. Grow
   * the system's viewBox and push this track — and any track below it — down to
   * open some up. Idempotent: once the room exists, the offset is already right.
   */
  function makeRoom(line, blockTop) {
    const svg = line.closest('svg');
    const inner = staffGroup(line);
    if (!svg || !inner) return;
    const m = TRANSLATE_RE.exec(inner.getAttribute('transform') || '');
    const vb = (svg.getAttribute('viewBox') || '').split(/\s+/).map(Number);
    if (!m || vb.length !== 4 || vb.some((v) => !Number.isFinite(v))) return;

    const ty = Number(m[2]);
    const delta = (-blockTop + EDGE_MARGIN) - ty;
    if (delta <= 0) return; // already enough room

    svg.setAttribute('viewBox', `${vb[0]} ${vb[1]} ${vb[2]} ${vb[3] + delta}`);
    svg.querySelectorAll('g[data-line]').forEach((other) => {
      const g = staffGroup(other);
      if (!g) return;
      const t = TRANSLATE_RE.exec(g.getAttribute('transform') || '');
      if (!t || Number(t[2]) < ty) return; // a track above this one: leave it put
      g.setAttribute('transform', `translate(${t[1]}, ${Number(t[2]) + delta})`);
    });
  }

  // el -> { src: the `d` we were given, out: the `d` we wrote, key: the layout
  // inputs used }. Keyed weakly so re-rendered rows are simply forgotten. The
  // key is remembered too, so if the staff path or the note heads land after
  // the voice path we redo the work from `src` once the real layout is known.
  const voiceState = new WeakMap();

  function processVoice(voiceEl) {
    const d = voiceEl.getAttribute('d');
    if (!d) return;
    const prev = voiceState.get(voiceEl);
    const ours = prev && prev.out === d;
    const src = ours ? prev.src : d;

    const line = voiceEl.closest('g[data-line]');
    if (!line || !VC.hasSecondVoice(src)) {
      voiceState.set(voiceEl, { src, out: d, key: 'single' });
      return;
    }

    const barlines = barlineXs(line);
    const heads = headBoxes(line);
    const key = `${barlines.length}:${heads.length}`;
    if (ours && prev.key === key) return; // already done, nothing new to learn

    makeRoom(line, liftLabels(line));
    let out = src;
    try {
      out = VC.flipVoiceOne(src, { barlines, heads }) || src;
    } catch (e) {
      console.warn('[drum-recolor] failed to lift a voice', e);
    }
    if (out !== d) voiceEl.setAttribute('d', out);
    voiceState.set(voiceEl, { src, out, key });
  }

  // -------------------------------------------------------------------------

  function sweep(root) {
    if (!root.querySelectorAll) return;
    root.querySelectorAll('path[class$="_vDrum"]:not([' + PROCESSED + '])').forEach(processPath);
    root.querySelectorAll('path[class$="_voice"]').forEach(processVoice);
  }

  sweep(document);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (!node.matches) { sweep(node); continue; }
        if (node.matches('path[class$="_vDrum"]')) processPath(node);
        else if (node.matches('path[class$="_voice"]')) processVoice(node);
        else sweep(node);
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
