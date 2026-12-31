// Writes DIFFERENCES.md: what a drawing has and the app does not have yet, by part.  node differences.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { INDEX, NAMES } from './notes.mjs';
const parts = JSON.parse(readFileSync(new URL('parts.json', import.meta.url), 'utf8')); let n = 0;
const body = parts.map((p, i) => `## Part ${i + 1}\n\n${p.of.map((id) => { const no = id === 'NotNeeded' ? 0 : ++n; return INDEX.ahead[id] ? `- **${no}. ${NAMES[id]}:** ${INDEX.ahead[id].join('. ')}.` : ''; }).filter(Boolean).join('\n')}`).join('\n\n');
writeFileSync(new URL('DIFFERENCES.md', import.meta.url), `# Where a drawing is ahead of the app\n\nEach line names something that is drawn and that was not found in the code of the app on 31 December 2026.\nSmall things like the wording of a sentence are not listed. A feature that is not here has no such difference that was found by reading the code; the pages were not laid over each other.\n\n${body}\n`);
console.log(`${Object.keys(INDEX.ahead).length} features have something ahead of the app.`);
