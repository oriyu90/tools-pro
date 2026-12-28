// Export via Mediabunny (lazy). MP3/FLAC/AAC encoders are separate lazy
// chunks (LGPL components stay unmodified and replaceable).
import type { PcmInfo } from "./audio-utils";

export type ExportFormat = "wav" | "mp3" | "flac" | "m4a" | "opus" | "webm" | "aiff";
export const FORMAT_INFO: Record<ExportFormat, { label: string; ext: string; mime: string; note: string }> = {
  wav: { label: "WAV（無圧縮）", ext: "wav", mime: "audio/wav", note: "マーカー埋め込み可・容量大" },
  mp3: { label: "MP3", ext: "mp3", mime: "audio/mpeg", note: "互換性が最も高い" },
  flac: { label: "FLAC（可逆圧縮）", ext: "flac", mime: "audio/flac", note: "無劣化でWAVより小さい" },
  m4a: { label: "M4A（AAC）", ext: "m4a", mime: "audio/mp4", note: "iPhone・Apple系に最適" },
  opus: { label: "Ogg Opus", ext: "opus", mime: "audio/ogg", note: "声用途で最小容量" },
  webm: { label: "WebM（Opus）", ext: "webm", mime: "audio/webm", note: "Chrome系向け" },
  aiff: { label: "AIFF（無圧縮）", ext: "aiff", mime: "audio/aiff", note: "DAW連携用" },
};

export async function encodeWithMediabunny(
  format: Exclude<ExportFormat, "wav" | "aiff">,
  pcm: Int16Array, info: PcmInfo,
  opts: { bitrateKbps?: number; title?: string; onProgress?: (ratio: number) => void } = {},
): Promise<Blob> {
  const mb = await import("mediabunny");
  const codecMap = { mp3: "mp3", flac: "flac", m4a: "aac", opus: "opus", webm: "opus" } as const;
  const codec = codecMap[format];
  if (format === "mp3" && !(await mb.canEncodeAudio("mp3"))) {
    const ext = await import("@mediabunny/mp3-encoder");
    ext.registerMp3Encoder();
  }
  if (format === "flac" && !(await mb.canEncodeAudio("flac"))) {
    const ext = await import("@mediabunny/flac-encoder");
    ext.registerFlacEncoder();
  }
  if (format === "m4a" && !(await mb.canEncodeAudio("aac"))) {
    const ext = await import("@mediabunny/aac-encoder");
    ext.registerAacEncoder();
  }
  if (!(await mb.canEncodeAudio(codec))) {
    throw new Error(`${FORMAT_INFO[format].label} はこのブラウザで書き出せません。WAV / MP3 / FLAC をお試しください。`);
  }
  const outputFormat = format === "mp3" ? new mb.Mp3OutputFormat()
    : format === "flac" ? new mb.FlacOutputFormat()
    : format === "m4a" ? new mb.Mp4OutputFormat()
    : format === "opus" ? new mb.OggOutputFormat()
    : new mb.WebMOutputFormat();
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: outputFormat, target });
  const source = new mb.AudioSampleSource({
    codec,
    bitrate: (opts.bitrateKbps ?? 128) * 1000,
  });
  output.addAudioTrack(source);
  if (opts.title) output.setMetadataTags({ title: opts.title });
  await output.start();
  // Feed in ~1s chunks of interleaved s16.
  const { channels, sampleRate } = info;
  const frames = Math.floor(pcm.length / channels);
  const chunkFrames = sampleRate;
  for (let start = 0; start < frames; start += chunkFrames) {
    const n = Math.min(chunkFrames, frames - start);
    const data = pcm.subarray(start * channels, (start + n) * channels);
    const sample = new mb.AudioSample({
      format: "s16", sampleRate, numberOfChannels: channels,
      timestamp: start / sampleRate,
      data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice(),
    });
    await source.add(sample);
    sample.close();
    opts.onProgress?.((start + n) / frames);
  }
  await output.finalize();
  if (!target.buffer) throw new Error("ダウンロードに失敗しました");
  return new Blob([target.buffer], { type: FORMAT_INFO[format].mime });
}
