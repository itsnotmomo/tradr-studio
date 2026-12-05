// Speech loudness for clip reels (#432, Mohamed 6 Dec 2026: "The last video reel of tradr markets, audio is too low").
// Clips come off YouTube/C-SPAN at -25 to -41 LUFS; reels sit around -14 to -11. Every clip reel gets the same step:
//   light hum cut + light noise reduction (only on a hissy source) -> gain to ~-18 LUFS -> gentle speech compression
//   -> true-peak safety limiter -> two-pass loudnorm to -12 LUFS integrated, true peak -1 dBTP, LINEAR (one gain, no pumping).
// The picture is copied as it is (no re-encode); the sound is re-encoded once (AAC 192k, 48 kHz).
// Then a check refuses the file unless its final loudness is -13 to -11 LUFS and its true peak is at most -1 dBTP.
//   npx tsx scripts/news/loudness.ts <in.mp4> <out.mp4>     fix one file (in and out must differ)
//   npx tsx scripts/news/loudness.ts --check <file.mp4>      measure + check only
import { spawnSync } from "node:child_process";

export const LOUD = { target: -12, tp: -1, min: -13, max: -11 } as const;
const TP_AIM = -1.5; // aim under -1 so the AAC encode's small overshoot still passes the check
const PRE = -18; // the level the compressor works at

export type Loudness = { i: number; tp: number; lra: number };

function stderrOf(args: string[]) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr?.slice(-600)}`);
  return r.stderr;
}

/** EBU R128 integrated loudness (LUFS), true peak (dBTP) and loudness range (LU) of the first audio track. */
export function measure(file: string): Loudness {
  const s = stderrOf(["-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const sum = s.slice(s.lastIndexOf("Summary:"));
  const num = (re: RegExp) => { const m = sum.match(re); if (!m) throw new Error(`no ${re} in ebur128 output`); return Number(m[1]); };
  return { i: num(/I:\s+(-?[\d.]+|-inf) LUFS/), tp: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/), lra: num(/LRA:\s+(-?[\d.]+) LU/) };
}

/** Problems with a finished file's loudness (empty = it passes). */
export function loudnessProblems(l: Loudness) {
  const out: string[] = [];
  if (!(l.i >= LOUD.min && l.i <= LOUD.max)) out.push(`loudness ${l.i} LUFS is outside ${LOUD.min} to ${LOUD.max}`);
  if (!(l.tp <= LOUD.tp)) out.push(`true peak ${l.tp} dBTP is above ${LOUD.tp}`);
  return out;
}

/** The source's noise floor (dBFS): the quiet 10th percentile of 100 ms RMS windows. */
function noiseFloor(file: string) {
  const s = stderrOf(["-i", file, "-map", "0:a:0", "-af", "aformat=channel_layouts=mono,asetnsamples=n=4800,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level", "-f", "null", "-"]);
  const v = [...s.matchAll(/RMS_level=(-?[\d.]+)/g)].map((m) => Number(m[1])).filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length * 0.1)] : -90;
}

/** The speech chain up to (not including) loudnorm. Denoise only when the noise sits within 30 dB of the speech. */
function chain(src: Loudness, floor: number, limit: number | null) {
  const f = ["highpass=f=70"];
  const denoise = floor - src.i > -30 && floor > -80;
  if (denoise) f.push(`afftdn=nr=6:nf=${Math.max(-80, Math.min(-20, Math.round(floor)))}:tn=1`);
  f.push(`volume=${(PRE - src.i).toFixed(2)}dB`);
  f.push("acompressor=threshold=-22dB:ratio=2:attack=15:release=250:knee=6:makeup=1");
  if (limit != null) f.push(`alimiter=limit=${Math.pow(10, limit / 20).toFixed(4)}:attack=5:release=60:level=0`);
  return { filters: f.join(","), denoise };
}

/** Fix one clip: speech processing + two-pass linear loudnorm, picture copied. Returns before/after and what was done. */
export function fixLoudness(input: string, output: string) {
  if (input === output) throw new Error("loudness: in and out must be different files");
  const before = measure(input);
  if (!Number.isFinite(before.i)) throw new Error("loudness: the clip is silent");
  const floor = noiseFloor(input);
  let limit: number | null = null;
  let pass1: Record<string, string> = {};
  let c = chain(before, floor, limit);
  // Pass 1: measure the processed speech. If its true peaks stand too far above its loudness for ONE linear gain to
  // -12 LUFS / -1.5 dBTP, a fast limiter shaves the peaks (plosives) and it is measured again, lower each time if needed.
  const allowed = TP_AIM - LOUD.target - 0.3; // peak-to-loudness room a linear loudnorm accepts, with a small margin
  for (let k = 0; k < 4; k++) {
    c = chain(before, floor, limit);
    const s = stderrOf(["-i", input, "-map", "0:a:0", "-af", `${c.filters},loudnorm=I=${LOUD.target}:TP=${TP_AIM}:LRA=11:print_format=json`, "-f", "null", "-"]);
    pass1 = JSON.parse(s.slice(s.lastIndexOf("{"), s.lastIndexOf("}") + 1));
    const room = Number(pass1.input_tp) - Number(pass1.input_i);
    if (room <= allowed) break;
    limit = (limit ?? Number(pass1.input_tp)) - (room - allowed) - 0.3;
  }
  const ln = `loudnorm=I=${LOUD.target}:TP=${TP_AIM}:LRA=11:measured_I=${pass1.input_i}:measured_TP=${pass1.input_tp}:measured_LRA=${pass1.input_lra}:measured_thresh=${pass1.input_thresh}:offset=${pass1.target_offset}:linear=true:print_format=json`;
  const s2 = stderrOf(["-y", "-i", input, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy",
    "-af", `${c.filters},${ln},aresample=48000`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", output]);
  const pass2 = JSON.parse(s2.slice(s2.lastIndexOf("{"), s2.lastIndexOf("}") + 1));
  const after = measure(output);
  return { before, after, noiseFloor: floor, denoise: c.denoise, limiter: limit, normalization: String(pass2.normalization_type), problems: [...loudnessProblems(after), ...(pass2.normalization_type === "linear" ? [] : ["loudnorm fell back to dynamic mode (can pump): not one linear gain"])] };
}

if (process.argv[1] && /loudness\.ts$/.test(process.argv[1])) {
  const [a, b] = process.argv.slice(2);
  try {
    if (a === "--check") { const l = measure(b); const p = loudnessProblems(l); console.log(JSON.stringify({ ...l, problems: p })); process.exit(p.length ? 1 : 0); }
    if (!a || !b) throw new Error("usage: loudness.ts <in.mp4> <out.mp4> | --check <file.mp4>");
    const r = fixLoudness(a, b);
    console.log(JSON.stringify(r));
    process.exit(r.problems.length ? 1 : 0);
  } catch (e) { console.error(e instanceof Error ? e.message : e); process.exit(1); }
}
