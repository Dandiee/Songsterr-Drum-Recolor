// Validate identifier.js against the real measure in test.html.
const fs = require('fs');
const path = require('path');
const ID = require('./identifier');

const dir = __dirname;
const reference = JSON.parse(fs.readFileSync(path.join(dir, 'reference.json'), 'utf8'));
const html = fs.readFileSync(path.join(dir, 'test.html'), 'utf8');

const m = /<path[^>]*class="[A-Za-z0-9_]*_vDrum"[^>]*\bd="([^"]*)"/.exec(html)
       || /<path[^>]*\bd="([^"]*)"[^>]*class="[A-Za-z0-9_]*_vDrum"/.exec(html);
const d = m[1];

const refIndex = ID.buildReferenceIndex(reference);
const { notes, unmatched, offset, group } = ID.identifyNotes(d, refIndex);

const uniq = notes.filter((n) => n.candidates.length === 1).length;
const ambig = notes.filter((n) => n.candidates.length > 1).length;

console.log(`offset=${offset}  detectedGroup=${group}`);
console.log(`notes identified: ${notes.length}  (unique=${uniq}, ambiguous=${ambig})`);
console.log(`unmatched pieces: ${unmatched.length}`);

console.log('\n-- first 20 notes --');
for (const n of notes.slice(0, 20)) {
  const ids = n.candidates.map((c) => `${c.group}/${c.category}/${c.subtype}`);
  const tag = ids.length === 1 ? ids[0] : `AMBIG(${ids.length}) ${ids.join(' | ')}`;
  console.log(`  x=${String(n.x).padStart(7)} pos=${n.staffPosition >= 0 ? '+' : ''}${n.staffPosition} fp='${n.fingerprint.slice(0, 24)}' -> ${tag}`);
}

console.log('\n-- unmatched fingerprints --');
const uc = {};
for (const u of unmatched) uc[u.fingerprint] = (uc[u.fingerprint] || 0) + 1;
for (const [fp, c] of Object.entries(uc)) console.log(`  x${c}: '${fp}'`);
