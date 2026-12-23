// X (#610): how long a tweet is the way X counts it. A link is always 23, an emoji (or any wide character) is 2.
export const X_MAX = 280;

const LINK = /(?:https?:\/\/|\b(?=[a-z0-9-]+\.(?:me|com|app|io|co)\b))[^\s]+/gi;
const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
const light = (c: number) => c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037);

export function xLength(text: string): number {
  let n = 0;
  const rest = text.normalize("NFC").replace(LINK, () => { n += 23; return ""; });
  for (const { segment } of seg.segment(rest)) {
    if (/\p{Extended_Pictographic}/u.test(segment)) n += 2;
    else for (const ch of segment) n += light(ch.codePointAt(0)!) ? 1 : 2;
  }
  return n;
}
