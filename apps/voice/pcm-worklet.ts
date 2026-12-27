// AudioWorklet processor source (loaded via Blob URL).
export const workletSource = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buffers = [[], []]; this.frames = 0; this.chunkFrames = 8192; }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channels = Math.min(2, input.length);
    for (let c = 0; c < channels; c++) this.buffers[c].push(new Float32Array(input[c]));
    this.frames += input[0].length;
    if (this.frames >= this.chunkFrames) this.flush(channels);
    return true;
  }
  flush(channels) {
    const total = this.buffers[0].reduce((s, b) => s + b.length, 0);
    const chans = [];
    for (let c = 0; c < channels; c++) {
      const merged = new Float32Array(total);
      let off = 0;
      for (const b of this.buffers[c]) { merged.set(b, off); off += b.length; }
      chans.push(merged);
    }
    this.buffers = [[], []]; this.frames = 0;
    this.port.postMessage({ type: "chunk", channels: chans }, chans.map((c) => c.buffer));
  }
}
registerProcessor("pcm-capture", PcmCapture);
`;
