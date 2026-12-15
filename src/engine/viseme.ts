/**
 * Text → AIUEO viseme timeline
 *
 * The built-in browser TTS (Web Speech API) exposes no audio stream, so loudness analysis is
 * impossible; visemes are derived from the text instead: Chinese via pinyin (pinyin-pro loaded
 * on demand), Japanese via kana rows, English by splitting syllables on vowel groups, and digits
 * falling back to their Chinese reading.
 *
 * Cloud TTS returns real audio; the timeline is then scaled to the actual duration and the
 * loudness envelope is layered on top.
 */

export type Viseme = 'REST' | 'A' | 'I' | 'U' | 'E' | 'O';

export interface VisemeSegment {
  viseme: Viseme;
  /** Start time relative to the beginning of the whole utterance (ms) */
  startMs: number;
  durMs: number;
  /** Character index (UTF-16) of this syllable, used to realign on boundary events */
  charIndex: number;
}

export interface VisemeTimeline {
  segments: VisemeSegment[];
  totalMs: number;
}

type PinyinFn = (text: string, options?: Record<string, unknown>) => string[];

let pinyinLoader: Promise<PinyinFn | null> | null = null;

function loadPinyin(): Promise<PinyinFn | null> {
  if (!pinyinLoader) {
    pinyinLoader = import('pinyin-pro')
      .then((mod) => (typeof mod.pinyin === 'function' ? (mod.pinyin as PinyinFn) : null))
      .catch(() => null);
  }
  return pinyinLoader;
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const KANA_RE = /[\u3041-\u309f\u30a0-\u30ff]/;
const LATIN_RE = /[A-Za-z]/;
const DIGIT_RE = /[0-9]/;

const PAUSE_LONG = '。！？.!?;；:：…—';
const PAUSE_SHORT = '，、,';

const PINYIN_INITIALS = [
  'zh',
  'ch',
  'sh',
  'b',
  'p',
  'm',
  'f',
  'd',
  't',
  'n',
  'l',
  'g',
  'k',
  'h',
  'j',
  'q',
  'x',
  'r',
  'z',
  'c',
  's',
];

const KANA_ROWS = [
  'あいうえお',
  'かきくけこ',
  'がぎぐげご',
  'さしすせそ',
  'ざじずぜぞ',
  'たちつてと',
  'だぢづでど',
  'なにぬねの',
  'はひふへほ',
  'ばびぶべぼ',
  'ぱぴぷぺぽ',
  'まみむめも',
  'やゆよ',
  'らりるれろ',
  'わを',
  'ぁぃぅぇぉ',
];

const SMALL_GLIDE: Viseme[][] = [
  ['I', 'A'],
  ['I', 'U'],
  ['I', 'O'],
];

const DIGIT_VISEMES: Record<string, Viseme[]> = {
  '0': ['I'],
  '1': ['I'],
  '2': ['E'],
  '3': ['A'],
  '4': ['I'],
  '5': ['U'],
  '6': ['I', 'U'],
  '7': ['I'],
  '8': ['A'],
  '9': ['I', 'O', 'U'],
};

const LATIN_DIGRAPHS: Record<string, Viseme[]> = {
  ee: ['I'],
  ea: ['I'],
  oo: ['U'],
  ou: ['O', 'U'],
  ai: ['A', 'I'],
  ay: ['A', 'I'],
  oa: ['O', 'A'],
  ie: ['I', 'E'],
  ei: ['E', 'I'],
  au: ['O'],
  aw: ['O'],
  ue: ['U', 'E'],
  ui: ['U', 'I'],
  oi: ['O', 'I'],
  oy: ['O', 'I'],
  eu: ['E', 'U'],
  ew: ['U'],
};

interface SyllableShape {
  visemes: Viseme[];
  /** Share of each vowel (same length as visemes, sums to 1; equal shares by default) */
  weights?: number[];
  /** Bilabial closure: full for b/p/m, light for f; other initials stay connected without forcing a closed mouth */
  bilabial?: 'full' | 'light' | 'none';
  /** Ends with a nasal / retroflex coda */
  closed: boolean;
}

class TimelineBuilder {
  public readonly segments: VisemeSegment[] = [];
  public t = 0;

  public push(viseme: Viseme, durMs: number, charIndex: number): void {
    if (durMs <= 0) return;
    const last = this.segments[this.segments.length - 1];
    if (last && last.viseme === viseme && Math.abs(last.startMs + last.durMs - this.t) < 0.5) {
      last.durMs += durMs;
    } else {
      this.segments.push({ viseme, startMs: this.t, durMs, charIndex });
    }
    this.t += durMs;
  }

  public extendLast(durMs: number): void {
    const last = this.segments[this.segments.length - 1];
    if (!last || last.viseme === 'REST' || durMs <= 0) return;
    last.durMs += durMs;
    this.t += durMs;
  }
}

function emitSyllable(
  b: TimelineBuilder,
  s: SyllableShape,
  charIndex: number,
  totalMs: number,
  closureMs: number
): void {
  const n = Math.max(1, s.visemes.length);
  // Only bilabials (b/p/m) and the light labiodental (f) get an explicit closure; other consonants stay connected without a forced click shut
  let leadRest = 0;
  if (s.bilabial === 'full') {
    leadRest = closureMs;
  } else if (s.bilabial === 'light') {
    leadRest = closureMs * 0.55;
  } else if (s.bilabial === undefined) {
    // Keeps the call signature compatible with the Japanese / English callers
    leadRest = closureMs * 0.45;
  }

  const body = Math.max(45, totalMs - leadRest);
  if (leadRest > 2) {
    b.push('REST', leadRest, charIndex);
  }
  const weights = s.weights && s.weights.length === n ? s.weights : null;
  const wSum = weights ? weights.reduce((a, c) => a + c, 0) : n;
  for (let i = 0; i < n; i++) {
    const share = weights ? weights[i] / Math.max(0.01, wSum) : 1 / n;
    b.push(s.visemes[i], body * share, charIndex);
  }
}

const APICAL_INITIALS = new Set(['zh', 'ch', 'sh', 'r', 'z', 'c', 's']);

function pinyinToVisemes(syllable: string): SyllableShape {
  const raw = syllable.toLowerCase().replace(/ü/g, 'v').replace(/[^a-z]/g, '');
  let s = raw;
  let initial = '';
  let bilabial: 'full' | 'light' | 'none' = 'none';

  if (s.startsWith('yu')) {
    // yu / yue / yuan / yun all start with the rounded U
    const rest = s.slice(2);
    if (rest === '' || rest === 'n') return { visemes: ['U'], bilabial: 'none', closed: rest === 'n' };
    if (rest === 'e') return { visemes: ['U', 'E'], weights: [0.32, 0.68], bilabial: 'none', closed: false };
    if (rest.startsWith('an')) return { visemes: ['U', 'A'], weights: [0.34, 0.66], bilabial: 'none', closed: true };
  }

  if (s.startsWith('y') || s.startsWith('w')) {
    initial = s[0];
  } else {
    for (const ini of PINYIN_INITIALS) {
      if (s.startsWith(ini)) {
        initial = ini;
        s = s.slice(ini.length);
        break;
      }
    }
  }

  if (initial === 'b' || initial === 'p' || initial === 'm') bilabial = 'full';
  else if (initial === 'f') bilabial = 'light';

  // Apical vowels in zhi / chi / shi / ri / zi / ci / si: not a spread "I" but a naturally relaxed E
  if (APICAL_INITIALS.has(initial) && s === 'i') {
    return { visemes: ['E'], bilabial, closed: false };
  }

  // Normalize y/w glides into standard final strings
  if (initial === 'y') {
    s = s.slice(1);
    if (s === 'i' || s === 'in' || s === 'ing') {
      return { visemes: ['I'], bilabial, closed: s.length > 1 };
    }
    s = 'i' + s;
  } else if (initial === 'w') {
    s = s.slice(1);
    if (s === 'u') return { visemes: ['U'], bilabial, closed: false };
    s = 'u' + s;
  }

  const closed = /[ngr]$/.test(s);
  const core = s.replace(/[ngr]+$/, '');

  // Weighted main-vowel table for common Mandarin compound finals (at most 2 clear shapes per character, removing rapid triphthong jitter)
  switch (core) {
    case 'a':
      return { visemes: ['A'], bilabial, closed };
    case 'o':
      return { visemes: ['O'], bilabial, closed };
    case 'e':
      return { visemes: ['E'], bilabial, closed };
    case 'i':
      return { visemes: ['I'], bilabial, closed };
    case 'u':
    case 'v':
      return { visemes: ['U'], bilabial, closed };
    case 'ai':
      return { visemes: ['A', 'I'], weights: [0.68, 0.32], bilabial, closed };
    case 'ei':
      return { visemes: ['E', 'I'], weights: [0.68, 0.32], bilabial, closed };
    case 'ao':
      return { visemes: ['A', 'O'], weights: [0.62, 0.38], bilabial, closed };
    case 'ou':
      return { visemes: ['O', 'U'], weights: [0.64, 0.36], bilabial, closed };
    case 'ia':
      return { visemes: ['I', 'A'], weights: [0.30, 0.70], bilabial, closed };
    case 'ie':
      return { visemes: ['I', 'E'], weights: [0.30, 0.70], bilabial, closed };
    case 'iao':
      return { visemes: ['A', 'O'], weights: [0.58, 0.42], bilabial, closed };
    case 'iu':
    case 'iou':
      return { visemes: ['I', 'U'], weights: [0.32, 0.68], bilabial, closed };
    case 'io':
      return { visemes: ['O', 'U'], weights: [0.72, 0.28], bilabial, closed };
    case 'ua':
      return { visemes: ['U', 'A'], weights: [0.32, 0.68], bilabial, closed };
    case 'uo':
      return { visemes: ['U', 'O'], weights: [0.30, 0.70], bilabial, closed };
    case 'ui':
    case 'uei':
      return { visemes: ['U', 'I'], weights: [0.34, 0.66], bilabial, closed };
    case 'uai':
      return { visemes: ['U', 'A'], weights: [0.34, 0.66], bilabial, closed };
    case 'ue':
    case 've':
      return { visemes: ['U', 'E'], weights: [0.32, 0.68], bilabial, closed };
    default: {
      const out: Viseme[] = [];
      for (const c of core) {
        if (c === 'a') out.push('A');
        else if (c === 'o') out.push('O');
        else if (c === 'e') out.push('E');
        else if (c === 'i') out.push('I');
        else if (c === 'u' || c === 'v') out.push('U');
      }
      const deduped = out.filter((v, i) => i === 0 || v !== out[i - 1]).slice(0, 2);
      return { visemes: deduped.length > 0 ? deduped : ['E'], bilabial, closed };
    }
  }
}

function fallbackVisemes(ch: string): SyllableShape {
  const order: Viseme[] = ['A', 'I', 'U', 'E', 'O'];
  const code = ch.codePointAt(0) ?? 0;
  return { visemes: [order[code % 5]], closed: false };
}

function safePinyin(fn: PinyinFn, ch: string): string | null {
  try {
    const r = fn(ch, { toneType: 'none', type: 'array' });
    const s = Array.isArray(r) && r.length > 0 ? r[0] : null;
    return typeof s === 'string' && /[a-z]/i.test(s) ? s : null;
  } catch {
    return null;
  }
}

function toHiragana(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 0x30a1 && code <= 0x30f6) return String.fromCharCode(code - 0x60);
  return ch;
}

function emitKana(b: TimelineBuilder, ch: string, charIndex: number, rate: number): void {
  const hira = toHiragana(ch);
  if (hira === 'ー') {
    b.extendLast(120 / rate);
    return;
  }
  if (hira === 'ん' || hira === 'っ') {
    b.push('REST', 90 / rate, charIndex);
    return;
  }
  const glide = 'ゃゅょ'.indexOf(hira);
  if (glide >= 0) {
    emitSyllable(b, { visemes: SMALL_GLIDE[glide], closed: false }, charIndex, 150 / rate, 20 / rate);
    return;
  }
  for (const row of KANA_ROWS) {
    const i = row.indexOf(hira);
    if (i >= 0) {
      const vowel = 'AIUEO'[i % 5] as Viseme;
      emitSyllable(b, { visemes: [vowel], closed: false }, charIndex, 170 / rate, 30 / rate);
      return;
    }
  }
  b.push('REST', 60 / rate, charIndex);
}

function isVowelLetter(c: string, indexInWord: number): boolean {
  if (c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u') return true;
  return c === 'y' && indexInWord > 0;
}

function vowelGroupToVisemes(group: string): Viseme[] {
  const g = group.toLowerCase();
  const digraph = LATIN_DIGRAPHS[g];
  if (digraph) return digraph;
  const out: Viseme[] = [];
  for (const c of g) {
    const v: Viseme | null =
      c === 'a'
        ? 'A'
        : c === 'e'
          ? 'E'
          : c === 'i' || c === 'y'
            ? 'I'
            : c === 'o'
              ? 'O'
              : c === 'u'
                ? 'U'
                : null;
    if (v && out[out.length - 1] !== v) out.push(v);
  }
  return out.length > 0 ? out : ['E'];
}

function emitLatinWord(
  b: TimelineBuilder,
  word: string,
  startIndex: number,
  rate: number
): void {
  const w = word.toLowerCase();
  const units: Array<{ cons: string; vowel: string }> = [];
  let i = 0;
  while (i < w.length) {
    let cons = '';
    while (i < w.length && !isVowelLetter(w[i], i)) {
      cons += w[i];
      i++;
    }
    let vowel = '';
    while (i < w.length && isVowelLetter(w[i], i)) {
      vowel += w[i];
      i++;
    }
    if (!cons && !vowel) break;
    units.push({ cons, vowel });
  }
  if (units.length === 0) return;

  const stride = Math.max(1, Math.floor(w.length / units.length));
  units.forEach((u, k) => {
    const idx = startIndex + Math.min(w.length - 1, k * stride);
    const visemes = u.vowel ? vowelGroupToVisemes(u.vowel) : (['E'] as Viseme[]);
    const total =
      ((u.cons ? 55 : 0) + (u.vowel ? 110 * Math.max(1, visemes.length) : 60)) / rate;
    emitSyllable(b, { visemes, closed: false }, idx, total, u.cons ? 50 / rate : 10 / rate);
  });
  b.push('REST', 30 / rate, startIndex + w.length - 1);
}

/**
 * Derives a viseme timeline from a piece of text.
 * `rate` matches the TTS speed (1 = normal), durations scale by its inverse.
 */
export async function buildVisemeTimeline(text: string, rate = 1): Promise<VisemeTimeline> {
  const safeRate = Math.min(2.5, Math.max(0.5, rate));
  // Kana means Japanese: skip pinyin for kanji (otherwise they would be read with Chinese sounds), use fallback visemes
  const isJapanese = KANA_RE.test(text);
  const pinyin = isJapanese ? null : await loadPinyin();
  const b = new TimelineBuilder();

  let utf16 = 0;
  let latinBuf = '';
  let latinStart = 0;

  const flushLatin = (): void => {
    if (!latinBuf) return;
    emitLatinWord(b, latinBuf, latinStart, safeRate);
    latinBuf = '';
  };

  for (const ch of Array.from(text)) {
    const idx = utf16;
    utf16 += ch.length;

    if (LATIN_RE.test(ch)) {
      if (!latinBuf) latinStart = idx;
      latinBuf += ch;
      continue;
    }
    flushLatin();

    if (CJK_RE.test(ch)) {
      const syllable = pinyin ? safePinyin(pinyin, ch) : null;
      emitSyllable(
        b,
        syllable ? pinyinToVisemes(syllable) : fallbackVisemes(ch),
        idx,
        (isJapanese ? 170 : 200) / safeRate,
        (isJapanese ? 30 : 40) / safeRate
      );
    } else if (KANA_RE.test(ch)) {
      emitKana(b, ch, idx, safeRate);
    } else if (DIGIT_RE.test(ch)) {
      emitSyllable(
        b,
        { visemes: DIGIT_VISEMES[ch] ?? ['E'], closed: false },
        idx,
        200 / safeRate,
        40 / safeRate
      );
    } else if (ch === '\n') {
      b.push('REST', 320 / safeRate, idx);
    } else if (PAUSE_LONG.includes(ch)) {
      b.push('REST', 300 / safeRate, idx);
    } else if (PAUSE_SHORT.includes(ch)) {
      b.push('REST', 140 / safeRate, idx);
    }
  }
  flushLatin();

  return { segments: b.segments, totalMs: b.t };
}

export function scaleTimeline(tl: VisemeTimeline, factor: number): VisemeTimeline {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 0.01) return tl;
  return {
    totalMs: tl.totalMs * factor,
    segments: tl.segments.map((s) => ({
      ...s,
      startMs: s.startMs * factor,
      durMs: s.durMs * factor,
    })),
  };
}

export function concatTimelines(list: VisemeTimeline[]): VisemeTimeline {
  const segments: VisemeSegment[] = [];
  let offset = 0;
  for (const tl of list) {
    for (const s of tl.segments) {
      segments.push({ ...s, startMs: s.startMs + offset });
    }
    offset += tl.totalMs;
  }
  return { segments, totalMs: offset };
}

/** Returns the viseme segment active at the given playback position (ms). */
export function findSegmentAt(tl: VisemeTimeline, ms: number): VisemeSegment | null {
  const segs = tl.segments;
  if (segs.length === 0) return null;
  let lo = 0;
  let hi = segs.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].startMs <= ms) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? segs[ans] : segs[0];
}

/** For boundary events: first segment whose charIndex is >= the given value (used to realign the timeline). */
export function findSegmentByChar(tl: VisemeTimeline, charIndex: number): VisemeSegment | null {
  for (const s of tl.segments) {
    if (s.charIndex >= charIndex) return s;
  }
  return tl.segments.length > 0 ? tl.segments[tl.segments.length - 1] : null;
}
