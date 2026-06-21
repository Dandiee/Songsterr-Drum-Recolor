/**
 * Songsterr drum note-head recolor — content script.
 *
 * Finds every `path[class$="_vDrum"]` (one per measure), identifies the note
 * heads against the bundled reference/config, and replaces each white path with
 * one path per configured color (plus a residual white path for everything
 * unmatched or left uncolored).
 *
 * Re-runs on DOM mutations because Songsterr re-renders rows on scroll/zoom.
 */
(async function () {
  'use strict';

  const ID = window.DrumIdentifier;
  const RC = window.DrumRecolor;
  if (!ID || !RC) {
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

  function sweep(root) {
    const sel = 'path[class$="_vDrum"]:not([' + PROCESSED + '])';
    (root.querySelectorAll ? root.querySelectorAll(sel) : []).forEach(processPath);
  }

  sweep(document);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches && node.matches('path[class$="_vDrum"]')) processPath(node);
        else sweep(node);
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
