// PCM helpers: master format is interleaved Int16.
export interface PcmInfo { sampleRate: number; channels: number; frames: number }
export function pcmDuration(info: PcmInfo): number { return info.frames / info.sampleRate; }

export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]!));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
export function interleave(channels: Float32Array[]): Float32Array {
  const frames = channels[0]?.length ?? 0;
  const out = new Float32Array(frames * channels.length);
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < channels.length; c++) out[i * channels.length + c] = channels[c]![i]!;
  return out;
}
/** min/max peaks, `perSecond` buckets. Returns interleaved [min,max,...] in -1..1 */
export function computePeaks(pcm: Int16Array, channels: number, sampleRate: number, perSecond = 100): Float32Array {
  const frames = Math.floor(pcm.length / channels);
  const bucket = Math.max(1, Math.floor(sampleRate / perSecond));
  const count = Math.max(1, Math.ceil(frames / bucket));
  const peaks = new Float32Array(count * 2);
  for (let b = 0; b < count; b++) {
    let min = 1, max = -1;
    const start = b * bucket, end = Math.min(frames, start + bucket);
    for (let f = start; f < end; f++) {
      for (let c = 0; c < channels; c++) {
        const v = pcm[f * channels + c]! / 32768;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    peaks[b * 2] = min === 1 ? 0 : min;
    peaks[b * 2 + 1] = max === -1 ? 0 : max;
  }
  return peaks;
}
export interface Marker { id: string; atSec: number; label: string }
export interface Trim { startSec: number; endSec: number }

/** Slice PCM by trim, apply fade in/out (seconds) and gain. Returns new Int16. */
export function renderPcm(
  pcm: Int16Array, info: PcmInfo, trim: Trim,
  opts: { fadeInSec?: number; fadeOutSec?: number; gainDb?: number; normalize?: boolean } = {},
): Int16Array {
  const { channels, sampleRate } = info;
  const startFrame = Math.max(0, Math.floor(trim.startSec * sampleRate));
  const endFrame = Math.min(info.frames, Math.ceil(trim.endSec * sampleRate));
  const frames = Math.max(0, endFrame - startFrame);
  const out = new Int16Array(frames * channels);
  let gain = Math.pow(10, (opts.gainDb ?? 0) / 20);
  if (opts.normalize) {
    let peak = 0;
    for (let i = startFrame * channels; i < endFrame * channels; i++)
      peak = Math.max(peak, Math.abs(pcm[i]!));
    if (peak > 0) gain *= 32767 / peak;
  }
  const fadeIn = Math.floor((opts.fadeInSec ?? 0) * sampleRate);
  const fadeOut = Math.floor((opts.fadeOutSec ?? 0) * sampleRate);
  for (let f = 0; f < frames; f++) {
    let g = gain;
    if (fadeIn > 0 && f < fadeIn) g *= f / fadeIn;
    if (fadeOut > 0 && f >= frames - fadeOut) g *= Math.max(0, (frames - f) / fadeOut);
    for (let c = 0; c < channels; c++) {
      const v = pcm[(startFrame + f) * channels + c]! * g;
      out[f * channels + c] = Math.max(-32768, Math.min(32767, Math.round(v)));
    }
  }
  return out;
}

/** WAV writer (16/24/float32) with cue markers. */
export function encodeWav(
  pcm: Int16Array, info: PcmInfo,
  opts: { bits?: 16 | 24 | 32; markers?: Marker[]; title?: string } = {},
): Blob {
  const bits = opts.bits ?? 16;
  const { channels, sampleRate } = info;
  const frames = Math.floor(pcm.length / channels);
  const bytesPerSample = bits / 8;
  const dataSize = frames * channels * bytesPerSample;
  const markers = (opts.markers ?? []).filter((m) => m.atSec >= 0 && m.atSec <= frames / sampleRate);
  const cueSize = markers.length ? 8 + 4 + markers.length * 24 : 0;
  let adtlSize = 0;
  const labels = markers.map((m) => new TextEncoder().encode(m.label || "marker"));
  if (markers.length) {
    adtlSize = 8 + 4 + labels.reduce((s, l) => s + 8 + 4 + l.length + 1 + ((l.length + 1) % 2), 0);
  }
  const total = 44 + dataSize + cueSize + adtlSize;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const wstr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i); };
  wstr(0, "RIFF"); v.setUint32(4, total - 8, true); wstr(8, "WAVE");
  wstr(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * channels * bytesPerSample, true);
  v.setUint16(32, channels * bytesPerSample, true);
  v.setUint16(34, bits, true);
  wstr(36, "data"); v.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i]!;
    if (bits === 16) { v.setInt16(off, s, true); off += 2; }
    else if (bits === 24) {
      const val = s << 8;
      u8[off] = val & 0xff; u8[off + 1] = (val >> 8) & 0xff; u8[off + 2] = (val >> 16) & 0xff;
      off += 3;
    } else { v.setFloat32(off, s / 32768, true); off += 4; }
  }
  if (markers.length) {
    wstr(off, "cue "); v.setUint32(off + 4, cueSize - 8, true);
    v.setUint32(off + 8, markers.length, true);
    markers.forEach((m, i) => {
      const o = off + 12 + i * 24;
      v.setUint32(o, i + 1, true);
      v.setUint32(o + 4, Math.round(m.atSec * sampleRate), true);
      wstr(o + 8, "data");
      v.setUint32(o + 12, 0, true); v.setUint32(o + 16, 0, true);
      v.setUint32(o + 20, Math.round(m.atSec * sampleRate), true);
    });
    off += cueSize;
    wstr(off, "LIST"); v.setUint32(off + 4, adtlSize - 8, true); wstr(off + 8, "adtl");
    let p = off + 12;
    markers.forEach((m, i) => {
      const label = labels[i]!;
      wstr(p, "labl"); v.setUint32(p + 4, 4 + label.length + 1, true);
      v.setUint32(p + 8, i + 1, true);
      u8.set(label, p + 12); u8[p + 12 + label.length] = 0;
      p += 8 + 4 + label.length + 1 + ((label.length + 1) % 2);
    });
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** AIFF writer (16bit big-endian PCM). */
export function encodeAiff(pcm: Int16Array, info: PcmInfo): Blob {
  const { channels, sampleRate } = info;
  const frames = Math.floor(pcm.length / channels);
  const dataSize = frames * channels * 2;
  const total = 54 + dataSize;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf); const u8 = new Uint8Array(buf);
  const wstr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i); };
  wstr(0, "FORM"); v.setUint32(4, total - 8, false); wstr(8, "AIFF");
  wstr(12, "COMM"); v.setUint32(16, 18, false);
  v.setInt16(20, channels, false); v.setUint32(22, frames, false); v.setInt16(26, 16, false);
  // 80-bit extended sample rate
  const exp = Math.floor(Math.log2(sampleRate));
  const mantissa = sampleRate / Math.pow(2, exp - 31);
  v.setUint16(28, exp + 16383, false); v.setUint32(30, Math.floor(mantissa), false); v.setUint32(34, 0, false);
  wstr(38, "SSND"); v.setUint32(42, dataSize + 8, false);
  v.setUint32(46, 0, false); v.setUint32(50, 0, false);
  let off = 54;
  for (let i = 0; i < pcm.length; i++) { v.setInt16(off, pcm[i]!, false); off += 2; }
  return new Blob([buf], { type: "audio/aiff" });
}
export function cueSheet(title: string, filename: string, markers: Marker[]): string {
  const lines = [`TITLE "${title.replaceAll('"', "'")}"`, `FILE "${filename}" WAVE`];
  markers.forEach((m, i) => {
    const totalFrames = Math.round(m.atSec * 75);
    const mm = Math.floor(totalFrames / 4500), ss = Math.floor((totalFrames % 4500) / 75), ff = totalFrames % 75;
    lines.push(`  TRACK ${String(i + 1).padStart(2, "0")} AUDIO`);
    lines.push(`    TITLE "${(m.label || `Marker ${i + 1}`).replaceAll('"', "'")}"`);
    lines.push(`    INDEX 01 ${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}:${String(ff).padStart(2, "0")}`);
  });
  return lines.join("\n") + "\n";
}
