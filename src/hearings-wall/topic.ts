/* Best-effort topic tag from the title alone (the one place this is decided; the resolver does not tag).
 * First matching rule wins. Anything else is "Other hearings". */
const RULES: Array<[string, RegExp]> = [
  ['Judiciary', /\b(judiciary|judge|justice department|doj|attorney general|supreme court|nominee|confirmation|fbi|patel|bondi|garland)\b/i],
  ['Intelligence', /\b(intelligence|cia|nsa|dni|gabbard|spy|surveillance|classified)\b/i],
  ['Defense', /\b(armed services|pentagon|defense|hegseth|military|troops|navy|army|air force|nato|ukraine)\b/i],
  ['Foreign affairs', /\b(foreign relations|foreign affairs|rubio|state department|ambassador|china|taiwan|iran|israel|russia|sanctions)\b/i],
  ['Economy & finance', /\b(banking|federal reserve|fed chair|powell|treasury|bessent|inflation|tariffs?|economy|budget|appropriations|finance committee|ways and means)\b/i],
  ['Health', /\b(health|hhs|kennedy|rfk|fda|cdc|nih|medicare|medicaid|vaccine|drug prices?)\b/i],
  ['Immigration & border', /\b(immigration|border|ice\b|deport|homeland security|noem|asylum)\b/i],
  ['Tech & AI', /\b(ai\b|artificial intelligence|tech|big tech|meta|google|tiktok|openai|zuckerberg|section 230|social media|privacy)\b/i],
  ['Energy & environment', /\b(energy|oil|gas|climate|epa|environment|nuclear|power grid)\b/i],
  ['Oversight', /\b(oversight|inspector general|comer|investigation|subpoena|epstein|whistleblower)\b/i],
];
export const OTHER_TOPIC = 'Other hearings';
export function topicOf(title: string): string {
  for (const [name, re] of RULES) if (re.test(title)) return name;
  return OTHER_TOPIC;
}
export const TOPIC_NAMES: string[] = [...RULES.map(([n]) => n), OTHER_TOPIC];

/** The drawer's topic for a clip: live channels use their tier, other-news clips one label, hearings the title rules. */
export function topicOfClip(c: { title: string; section?: string; tier?: string }): string {
  if (c.section === 'live') return c.tier ?? 'Live';
  if (c.section === 'clip') return 'News clips';
  return topicOf(c.title);
}
