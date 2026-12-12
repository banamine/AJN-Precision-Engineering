export const fillerArtFor = (name: string): string | undefined =>
  /limbaugh|^rush\b/i.test(name) ? '/ajn-art/onair-rush-limbaugh.jpg'
  : /quash/i.test(name) ? '/ajn-art/onair-the-quash.jpg'
  : /nebel/i.test(name) ? '/ajn-art/onair-long-john-nebel.jpg'
  : /mystery\s+theat|cbsrmt/i.test(name) ? '/ajn-art/onair-cbs-mystery-theater.jpg'
  : undefined;
