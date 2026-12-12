import { fillerArtFor } from './fillerArt';
import { existsSync } from 'node:fs';
const cases: [string, string | undefined][] = [
  ['Rush Limbaugh', '/ajn-art/onair-rush-limbaugh.jpg'],
  ['The Quash', '/ajn-art/onair-the-quash.jpg'],
  ['Long John Nebel', '/ajn-art/onair-long-john-nebel.jpg'],
  ['CBS Radio Mystery Theater', '/ajn-art/onair-cbs-mystery-theater.jpg'],
  ['SUSPENSE', undefined],
  ['Dimension X', undefined],
];
let bad = 0;
for (const [n, want] of cases) { const got = fillerArtFor(n); if (got !== want) { bad++; console.error('FAIL', n, got, want); } if (got && !existsSync('public' + got)) { bad++; console.error('MISSING FILE', got); } }
if (bad) process.exit(1);
console.log('fillerArt: all', cases.length, 'cases pass');
