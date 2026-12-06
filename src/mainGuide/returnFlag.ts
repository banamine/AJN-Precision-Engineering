// Tiny shared flag: "the viewer expanded the player from Main Guide View, so offer a way back".
// Kept in its own module so App.tsx can import it without pulling in the lazy guide page.
let flag = false;
const subs = new Set<() => void>();
export function setReturnToGuide(v: boolean): void {
  if (flag === v) return;
  flag = v;
  subs.forEach((f) => f());
}
export function getReturnToGuide(): boolean { return flag; }
export function subscribeReturnToGuide(f: () => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}
