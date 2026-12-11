# On Air radio show pictures (2026-12-10)
Adds the CBS Radio Mystery Theater picture. Rush, The Quash and Long John Nebel pictures were already in the app (checked: byte-identical to the photos you sent).
Unzip over the project root. Changed: src/onair/fillerArt.ts. New: public/ajn-art/onair-cbs-mystery-theater.jpg, src/onair/fillerArt.test.ts.
Test: npx tsx src/onair/fillerArt.test.ts  ->  "fillerArt: all 6 cases pass"
Shows on the stage cover box whenever a CBS Radio Mystery Theater episode plays as filler.
