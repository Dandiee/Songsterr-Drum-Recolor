# Songsterr Drum Note Recolor (Firefox add-on)

Recolors drum note heads on [songsterr.com](https://www.songsterr.com) so each
piece of the kit can have its own color in the rendered sheet. Colors are fully
configurable and resolved hierarchically (per kit, per category, or per
individual articulation).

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

## Files

- `manifest.json` — extension manifest (Firefox MV2)
- `identifier.js` — SVG path parsing + note-head identification (`window.DrumIdentifier`)
- `recolor.js` — color resolution + per-color path grouping (`window.DrumRecolor`)
- `content.js` — content script: finds `_vDrum` paths, recolors them, re-runs on mutations
- `reference.json` — the note reference **and** the color config
- `runtest.js` — optional Node harness that runs the identifier against `test.html`

## Testing (optional, dev only)

```sh
node runtest.js
```

Runs the identifier against the bundled `test.html` measure and prints how many
note heads were identified. Node is only needed for this test, never for the
add-on itself.

## Packaging

To produce an installable file, zip the contents of this folder (not the folder
itself), rename to `.xpi`, and submit to https://addons.mozilla.org for signing.
