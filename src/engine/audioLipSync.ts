/**
 * Cloud TTS / real audio waveform-driven lip-sync analysis engine (pure WebAudio DSP)
 *
 * 1. Whole-waveform analysis before playback (AudioBuffer → 10ms frame envelope + zero-crossing rate + adaptive noise gate + speech-island VAD)
 * 2. Text phoneme timeline → precise alignment to real speech islands (leading / mid-sentence breath / trailing silence keep the mouth 100% closed, no drift)
 * 3. Real-time 2048-pt FFT formant extraction (detects sibilants s/sh/x/f and low / mid / high vowel tendencies)
 */

import type { VisemeSegment, VisemeTimeline } from './viseme';

export interface SpeechIsland {
  startMs: number;
  endMs: number;
  peak: number;
}

export interface AudioLipAnalysis {
  durationMs: number;
  hopMs: number;
  /** Normalized loudness envelope [0..1] (exactly 0 in silence) */
  energy: Float32Array;
  /** Sibilant / breath ratio [0..1] (high for voiceless fricatives like s/sh/x/f; auto-reduces jaw opening) */
  sibilant: Float32Array;
  /** Voiced flag after hysteresis smoothing (0/1) */
  voiced: Uint8Array;
  /** Real voiced spans (speech islands); very short plosive gaps merged, real breath pauses kept */
  islands: SpeechIsland[];
}

export interface AudioFrameSample {
  energy: number;
  sibilant: number;
  voiced: boolean;
}

export interface LiveFormantCues {
  /** Voiceless fricative strength [0..1] */
  sibilance: number;
  /** Mouth-corner spread / round tendency [-1..1] (positive toward I/E, negative toward O/U) */
  formBias: number;
  /** Rounding tendency [0..1] (toward O/U) */
  roundBias: number;
  /** Spectral confidence [0..1] */
  confidence: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function percentile(values: Float32Array, p: number): number {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
}

/**
 * Scans the whole decoded audio once before playback (usually <2ms): 10ms loudness envelope,
 * sibilant features and real voiced spans.
 */
export function analyzeAudioBuffer(buffer: AudioBuffer, hopMs = 10): AudioLipAnalysis {
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const durationMs = (len / sr) * 1000;
  const chCount = buffer.numberOfChannels;

  // Mono downmix
  const mono = new Float32Array(len);
  for (let c = 0; c < chCount; c++) {
    const ch = buffer.getChannelData(c);
    const gain = 1 / chCount;
    for (let i = 0; i < len; i++) {
      mono[i] += ch[i] * gain;
    }
  }

  const hopSamples = Math.max(1, Math.round((sr * hopMs) / 1000));
  const winSamples = Math.max(hopSamples, Math.round((sr * 25) / 1000));
  const frameCount = Math.max(1, Math.ceil(len / hopSamples));

  const rawRms = new Float32Array(frameCount);
  const rawZcr = new Float32Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    const center = f * hopSamples;
    const start = Math.max(0, center - (winSamples >> 1));
    const end = Math.min(len, start + winSamples);
    const count = Math.max(1, end - start);

    let sumSq = 0;
    let crossings = 0;
    let prev = mono[start];
    for (let i = start; i < end; i++) {
      const s = mono[i];
      sumSq += s * s;
      if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) crossings++;
      prev = s;
    }
    rawRms[f] = Math.sqrt(sumSq / count);
    // Convert zero-crossing rate to an approximate frequency (Hz)
    rawZcr[f] = (crossings / count) * (sr * 0.5);
  }

  // Adaptive noise floor and peak calibration (handles quiet / loud cloud voices)
  const noiseFloor = Math.max(0.004, percentile(rawRms, 0.12) * 1.45);
  const peakCeil = Math.max(noiseFloor + 0.04, percentile(rawRms, 0.94));
  const dynSpan = Math.max(0.03, peakCeil - noiseFloor);

  const energy = new Float32Array(frameCount);
  const sibilant = new Float32Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    const norm = clamp((rawRms[f] - noiseFloor) / dynSpan, 0, 1);
    // Soft-knee compression: quiet syllables still move clearly, silence stays exactly 0
    energy[f] = norm > 0.015 ? Math.pow(norm, 0.76) : 0;
    // ZCR above ~2800Hz with low-to-mid energy is usually an s/sh/x/f sibilant
    const sibScore = clamp((rawZcr[f] - 2600) / 3200, 0, 1);
    sibilant[f] = energy[f] > 0.04 ? sibScore : 0;
  }

  // Light 3-point smoothing to remove single-frame spikes
  const smoothEnergy = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const prev = f > 0 ? energy[f - 1] : energy[f];
    const next = f + 1 < frameCount ? energy[f + 1] : energy[f];
    smoothEnergy[f] = prev * 0.22 + energy[f] * 0.56 + next * 0.22;
  }

  // Hysteresis VAD (two thresholds avoid flicker at the boundary)
  const voiced = new Uint8Array(frameCount);
  let active = false;
  for (let f = 0; f < frameCount; f++) {
    const e = smoothEnergy[f];
    if (!active && e >= 0.11) active = true;
    else if (active && e < 0.05) active = false;
    voiced[f] = active ? 1 : 0;
  }

  // Bridge in-sentence plosive / phoneme gaps shorter than 95ms; keep real punctuation / breath pauses >= 95ms
  const maxBridgeFrames = Math.round(95 / hopMs);
  let gapStart = -1;
  for (let f = 0; f < frameCount; f++) {
    if (voiced[f] === 0) {
      if (gapStart < 0) gapStart = f;
    } else {
      if (gapStart > 0 && f - gapStart <= maxBridgeFrames) {
        for (let k = gapStart; k < f; k++) voiced[k] = 1;
      }
      gapStart = -1;
    }
  }

  // Drop very short noise clicks (< 40ms) and collect speech islands
  const minIslandFrames = Math.max(2, Math.round(40 / hopMs));
  const islands: SpeechIsland[] = [];
  let runStart = -1;
  for (let f = 0; f <= frameCount; f++) {
    const v = f < frameCount ? voiced[f] : 0;
    if (v === 1 && runStart < 0) {
      runStart = f;
    } else if (v === 0 && runStart >= 0) {
      const lenF = f - runStart;
      if (lenF >= minIslandFrames) {
        let peak = 0;
        for (let k = runStart; k < f; k++) {
          if (smoothEnergy[k] > peak) peak = smoothEnergy[k];
        }
        islands.push({
          startMs: runStart * hopMs,
          endMs: Math.min(durationMs, f * hopMs),
          peak,
        });
      } else {
        for (let k = runStart; k < f; k++) voiced[k] = 0;
      }
      runStart = -1;
    }
  }

  return {
    durationMs,
    hopMs,
    energy: smoothEnergy,
    sibilant,
    voiced,
    islands,
  };
}

/** Linearly samples the pre-analysed envelope at a given millisecond (supports lookahead). */
export function sampleAudioFrame(analysis: AudioLipAnalysis, ms: number): AudioFrameSample {
  const n = analysis.energy.length;
  if (n === 0 || ms < 0 || ms > analysis.durationMs) {
    return { energy: 0, sibilant: 0, voiced: false };
  }
  const f = ms / analysis.hopMs;
  const i0 = clamp(Math.floor(f), 0, n - 1);
  const i1 = clamp(i0 + 1, 0, n - 1);
  const frac = f - i0;
  return {
    energy: analysis.energy[i0] * (1 - frac) + analysis.energy[i1] * frac,
    sibilant: analysis.sibilant[i0] * (1 - frac) + analysis.sibilant[i1] * frac,
    voiced: analysis.voiced[i0] === 1 || analysis.voiced[i1] === 1,
  };
}

/**
 * Aligns the text-derived viseme timeline to the real speech islands (VAD):
 * - Leading silence, mid-sentence breaths and trailing silence are strictly REST (never open the mouth without sound)
 * - When the clause count matches the island count, map them one-to-one onto the real start/end times
 * - Otherwise map proportionally by total voiced time and skip every real pause
 */
export function alignTimelineToAudio(
  base: VisemeTimeline,
  analysis: AudioLipAnalysis
): VisemeTimeline {
  const totalMs = analysis.durationMs;
  const islands = analysis.islands;
  if (base.segments.length === 0 || islands.length === 0 || totalMs <= 0) {
    return base;
  }

  // Split the text timeline into clauses at long pauses (REST >= 110ms, i.e. commas / periods / newlines)
  const clauses: VisemeSegment[][] = [];
  let cur: VisemeSegment[] = [];
  for (const seg of base.segments) {
    if (seg.viseme === 'REST' && seg.durMs >= 110) {
      if (cur.length > 0) {
        clauses.push(cur);
        cur = [];
      }
    } else {
      cur.push(seg);
    }
  }
  if (cur.length > 0) clauses.push(cur);

  // Trim extra leading and trailing REST from each clause
  const trimmedClauses = clauses
    .map((cl) => {
      let s = 0;
      let e = cl.length;
      while (s < e && cl[s].viseme === 'REST') s++;
      while (e > s && cl[e - 1].viseme === 'REST') e--;
      return cl.slice(s, e);
    })
    .filter((cl) => cl.length > 0);

  if (trimmedClauses.length === 0) return base;

  const out: VisemeSegment[] = [];
  let cursorMs = 0;

  const pushSeg = (viseme: VisemeSegment['viseme'], startMs: number, durMs: number, charIndex: number) => {
    if (durMs <= 0.5) return;
    const prev = out[out.length - 1];
    if (prev && prev.viseme === viseme && Math.abs(prev.startMs + prev.durMs - startMs) < 1) {
      prev.durMs += durMs;
    } else {
      out.push({ viseme, startMs, durMs, charIndex });
    }
  };

  if (trimmedClauses.length === islands.length) {
    // Exact clause ↔ speech island 1:1 mapping
    for (let k = 0; k < islands.length; k++) {
      const isl = islands[k];
      const cl = trimmedClauses[k];
      if (isl.startMs > cursorMs + 1) {
        pushSeg('REST', cursorMs, isl.startMs - cursorMs, cl[0].charIndex);
      }
      const clDur = cl.reduce((acc, s) => acc + s.durMs, 0);
      const islDur = Math.max(10, isl.endMs - isl.startMs);
      const scale = clDur > 0 ? islDur / clDur : 1;
      let t = isl.startMs;
      for (const s of cl) {
        const d = s.durMs * scale;
        pushSeg(s.viseme, t, d, s.charIndex);
        t += d;
      }
      cursorMs = isl.endMs;
    }
  } else {
    // Clause and pause counts differ: map every viseme into the real speech islands by cumulative voiced time, strictly skipping silent gaps
    const flatSpeech: VisemeSegment[] = [];
    for (const cl of trimmedClauses) {
      for (const s of cl) flatSpeech.push(s);
    }
    const speechTotal = flatSpeech.reduce((acc, s) => acc + s.durMs, 0);
    const voicedTotal = islands.reduce((acc, isl) => acc + (isl.endMs - isl.startMs), 0);
    if (speechTotal <= 0 || voicedTotal <= 0) return base;

    // Precompute the cumulative voiced-time → real audio-time mapping
    const scale = voicedTotal / speechTotal;
    let islIdx = 0;
    let islOffset = 0; // Milliseconds already consumed in the current island

    // Leading silence
    if (islands[0].startMs > 1) {
      pushSeg('REST', 0, islands[0].startMs, flatSpeech[0].charIndex);
      cursorMs = islands[0].startMs;
    }

    for (const seg of flatSpeech) {
      let rem = seg.durMs * scale;
      while (rem > 0.5 && islIdx < islands.length) {
        const isl = islands[islIdx];
        const islLen = isl.endMs - isl.startMs;
        const avail = islLen - islOffset;
        if (avail <= 0.5) {
          const prevEnd = isl.endMs;
          islIdx++;
          islOffset = 0;
          if (islIdx < islands.length) {
            const nextStart = islands[islIdx].startMs;
            if (nextStart > prevEnd + 1) {
              pushSeg('REST', prevEnd, nextStart - prevEnd, seg.charIndex);
            }
            cursorMs = nextStart;
          }
          continue;
        }
        const take = Math.min(rem, avail);
        const startAt = isl.startMs + islOffset;
        pushSeg(seg.viseme, startAt, take, seg.charIndex);
        islOffset += take;
        cursorMs = startAt + take;
        rem -= take;
      }
    }
  }

  // Trailing silence
  if (totalMs > cursorMs + 1) {
    const lastChar = out.length > 0 ? out[out.length - 1].charIndex : 0;
    pushSeg('REST', cursorMs, totalMs - cursorMs, lastChar);
  }

  return { segments: out, totalMs };
}

/**
 * Real-time 2048-pt FFT formant analysis (approximate F1/F2 and voiceless-fricative energy ratio):
 * applies a light acoustic correction to cloud TTS audio (e.g. close the mouth on s/sh/x/f, add rounding on low, mellow sounds).
 */
export function extractLiveFormantCues(
  freqDb: Float32Array,
  sampleRate: number
): LiveFormantCues {
  const binCount = freqDb.length;
  if (binCount === 0 || sampleRate <= 0) {
    return { sibilance: 0, formBias: 0, roundBias: 0, confidence: 0 };
  }
  const hzPerBin = (sampleRate * 0.5) / binCount;

  const bandPower = (loHz: number, hiHz: number): number => {
    const b0 = clamp(Math.floor(loHz / hzPerBin), 1, binCount - 1);
    const b1 = clamp(Math.ceil(hiHz / hzPerBin), b0, binCount - 1);
    let sum = 0;
    for (let i = b0; i <= b1; i++) {
      const db = freqDb[i];
      if (db > -95) {
        sum += Math.pow(10, db / 10);
      }
    }
    return sum / Math.max(1, b1 - b0 + 1);
  };

  const pLow = bandPower(220, 580);      // F1 low band (U / I / nasal)
  const pF1Hi = bandPower(580, 1150);    // F1 high band (A / O open resonance)
  const pF2Mid = bandPower(1150, 2200);  // F2 mid band (A / E)
  const pF2Hi = bandPower(2200, 3800);   // F2 high band (I / E spread lips)
  const pSib = bandPower(4200, 8200);    // Voiceless fricatives (s / sh / x / f)

  const vocalTotal = pLow + pF1Hi + pF2Mid + pF2Hi + 1e-10;
  const total = vocalTotal + pSib;
  // Only emit useful acoustic tendencies when total power is above the ambient floor
  const totalDb = 10 * Math.log10(total + 1e-12);
  const confidence = clamp((totalDb + 64) / 26, 0, 1);
  if (confidence <= 0.02) {
    return { sibilance: 0, formBias: 0, roundBias: 0, confidence: 0 };
  }

  const sibilance = clamp((pSib / total) * 2.4, 0, 1);
  const hiRatio = (pF2Hi + pF2Mid * 0.45) / vocalTotal;
  const loRatio = (pLow + pF1Hi * 0.55) / vocalTotal;

  // High-frequency energy favours spread lips (I/E); low-frequency concentration favours rounding (O/U)
  const formBias = clamp((hiRatio - loRatio) * 1.4, -1, 1);
  const roundBias = clamp((pLow / vocalTotal - 0.36) * 2.1, 0, 1);

  return { sibilance, formBias, roundBias, confidence };
}
