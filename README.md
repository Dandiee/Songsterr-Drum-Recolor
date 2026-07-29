# Songsterr Drum Note Recolor (Firefox add-on)

Makes drum tabs on [songsterr.com](https://www.songsterr.com) easier to read:

- **Recolors note heads** so each piece of the kit has its own color. Colors are
  fully configurable and resolved hierarchically (per kit, per category, or per
  individual articulation).
- **Fixes two-voice layout** — Songsterr stacks both voices below the staff and
  beams both along the bottom; this lifts voice 1 above the staff with its beam
  on top, the way standard notation reads.

## Install (temporary, for development/testing)

1. Open Firefox at `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` in this folder.
3. Open any drum tab on Songsterr. Note heads with a configured color are recolored.

A temporary add-on stays loaded until you restart Firefox.

## Configuring colors

There is **no build step** — the add-on reads `reference.json` at runtime.

Add a `"color"` (any CSS color string) anywhere in `reference.json`:

- on a **group** (e.g. `Drumset`) — colors every note in that kit,
- on a **category** (e.g. `Snare`) — colors every articulation of that drum,
- on a **subtype** (a single articulation) — colors just that one.

The **deepest** definition wins: subtype → category → group → (none = stays
white). After editing, just reload the add-on.

```jsonc
{
  "groups": [
    {
      "name": "Drumset",
      "color": "#9b59b6",          // whole kit purple…
      "categories": [
        { "name": "Snare", "color": "#3498db",   // …but snare blue…
          "subtypes": [
            { "name": "Rim shot", "color": "#e74c3c", ... }  // …rim shot red
          ]
        }
      ]
    }
  ]
}
```

## How it works

Songsterr renders the score as inline **SVG**; every measure's note heads live in
a single `path[class$="_vDrum"]` element. For each such path the add-on:

1. **Parses** the path data (command-aware: handles relative commands and arcs)
   and splits it into individual note-head geometries.
2. Derives each note's **staff position** from its vertical position (snapped to
   the staff grid) and a **fingerprint** (the sequence of path commands).
3. **Matches** each note against `reference.json` using fingerprint + staff
   position + a `bold` flag (thin vs. bold "×" cymbal heads), narrowing further
   by auto-detecting the sheet's instrument group.
4. **Rewrites** the white path into one `<path>` per configured color (plus a
   residual white path for unmatched / uncolored notes), preserving the geometry
   exactly. Colors are applied as `fill: … !important` so they override
   Songsterr's stylesheet.

It re-runs on DOM changes, since Songsterr re-renders rows on scroll/zoom.

## Two-voice layout

Songsterr doesn't attach stems to the note heads. It draws the rhythm as a block
of stems and beams *below* the staff, joined to the heads by plain leader lines,
and with two voices it stacks two such blocks — then beams **both** of them along
their lower edge:

```
     staff            y   0 … 48
     voice 1 block    y  62 … 80   beam along y78  (bottom)
     voice 2 block    y  87 …105   beam along y103 (bottom)
```

Conventional notation puts voice 1 above the staff with its beam on top and
leaves voice 2 below, so `voices.js` lifts voice 1's whole block over the staff,
flips it so the beam caps it, and redirects voice 1's leaders to run *up* to meet
it — giving one continuous stem from beam to note head:

```
     voice 1 beam    ═══════       y -32 … -30   ─┐ block 1,
     voice 1 stems    │ │ │                       │ mirrored
     note heads       ✕ ✕ ✕                      ─┘
     staff            y   0 … 48
     note heads       ● ● ●
     leaders          │ │ │
     voice 2 block    y  62 … 80   beam along y78
```

There are just two rules, and no tuning constants.

**Voice 2 drops into block 1** — the slot a single-voice tab uses — and is
otherwise left exactly as Songsterr drew it, since that's the default view and it
already reads correctly. It only sat down at y87 to leave room for voice 1 above
it; once voice 1 is over the staff, staying put would trail its stems ~25px
further below the notes than they need to go. Its leaders end at the block rather
than y63.5, closing the small gap Songsterr leaves.

**Voice 1 becomes its mirror image through the staff.** Reflecting block 1 about
the staff (`mirror(y) = 48 - y`) lands it at y-32…-14, which flips it so the beam
caps the block *and* puts that beam exactly as far above the top line as voice 2's
sits below the bottom one. The two are symmetric by construction — there is no
distance to tune, and nothing to keep in sync if voice 2 ever moves.

The mirrored block ends at y-14, below the cymbal heads that sit just above the
staff, so voice 1's stems are cut to length individually — each runs from the beam
down to its own head, and a chord's stem runs to the *lowest* head so every note
touches it. That makes voice 1's leaders redundant, and dropping them is what lets
a head shared by both voices take one stem from each. Rests have no head to reach
and keep the length Songsterr gave them.

Two side-effects `content.js` cleans up. Section markers ("Main Riff", "Verse")
live in exactly the band the beam occupies, so `liftLabels` moves any label that
overlaps it just clear. And if a system is too short to hold the mirrored voice
— Songsterr sizes each one to fit only its own content — `makeRoom` grows the
`<svg>` viewBox and pushes the staff group down. Both target absolute positions
rather than nudging by a delta, so the constant re-sweeps from Songsterr's
re-rendering can't make a system creep.

Which leaders belong to voice 1 is decided by the column's stems: a leader is
voice 1's when its column carries a voice-1 stem and either no voice-2 stem or a
note head above the staff (voice 1 being the upper part). Where both voices play
the same note Songsterr draws one head with one leader, so voice 1 gets a second
leader to it — one head, two stems, as coincident voices are engraved anyway.

Songsterr draws every stem downward, so it anchors each leader at its note head's
**bottom left** — right for a downward stem, wrong both ways for an upward one.
Reusing that anchor draws the stem through the head and hangs it off the wrong
side. Heads differ in both dimensions (6.93 / 8.76 / 11px tall, 9.68 / 9.79 /
12px wide), so rather than fixed nudges, `attachPoint` reflects the anchor inside
the head's own measured box: 1.5px above a ✕'s bottom becomes 1.5px below its
top, and 1.47px right of its left edge becomes 1.47px left of its right edge.

The whole column travels together: the stem, the leaders that fed it, and its
beams — full beams re-span stem to stem with each end following its own column,
while beamlets keep their exact stub width. A chord's notes share one stem, so
such a column reflects across the *cluster* of its heads rather than any single
one: Songsterr offsets notes a second apart to either side of the stem, and only
the cluster reflection keeps the stem touching both.

Only the block **tops** (y62 and y87) are fixed. Songsterr grows a block downward
when a measure needs another beam level — a grace note pushes block 2 from
y87…105 to y87…110 — so a shape is assigned to a block by where it *starts*, and
each block's real depth is read back from the shapes. Matching against a
hard-coded height instead leaves those shapes unclassified, which makes the
measure look single-voice and silently skips the entire system.

Grace notes ("before notes") are drawn inside a block at reduced scale: 1px beams
instead of 2px, and stems that stop short of the block's bottom. They belong to a
voice but aren't part of its rhythm, so `isGraceMark` picks them out and their
whole column — mark and leader — is passed through untouched.

Only measures holding *both* blocks are touched — measures are delimited by the
full-height barlines in the sibling `_strings` path. That keeps single-voice tabs
looking exactly as Songsterr drew them, and it's also what makes the rewrite a
no-op on its own output: once voice 1 has left y62…80 its measures no longer
qualify, so a stray second pass can't drag its leaders back down.

## Files

- `manifest.json` — extension manifest (Firefox MV2)
- `identifier.js` — SVG path parsing + note-head identification (`window.DrumIdentifier`)
- `recolor.js` — color resolution + per-color path grouping (`window.DrumRecolor`)
- `voices.js` — two-voice layout fix (`window.DrumVoices`)
- `content.js` — content script: finds `_vDrum` and `_voice` paths, applies both passes, re-runs on mutations
- `reference.json` — the note reference **and** the color config

`Original.html` and `Original_MultiVoice.html` are captured Songsterr pages
(single- and two-voice) kept around as reference for the geometry above.

## Packaging

To produce an installable file, zip the contents of this folder (not the folder
itself), rename to `.xpi`, and submit to https://addons.mozilla.org for signing.
