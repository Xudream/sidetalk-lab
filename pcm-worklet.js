// Downsample independently of the device clock. Each output sample is the mean
// over its source interval, including fractional boundary contributions.
class PCMSource extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.remaining = this.ratio;
    this.sum = 0;
    this.frame = new DataView(new ArrayBuffer(1024));
    this.index = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const value of channel) {
      let available = 1;
      while (available > 1e-8) {
        const used = Math.min(available, this.remaining);
        this.sum += value * used;
        available -= used;
        this.remaining -= used;
        if (this.remaining > 1e-8) continue;
        const sample = Math.max(-1, Math.min(1, this.sum / this.ratio));
        this.frame.setInt16(2 * this.index++, sample * (sample < 0 ? 32768 : 32767), true);
        this.remaining = this.ratio;
        this.sum = 0;
        if (this.index === 512) {
          this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
          this.frame = new DataView(new ArrayBuffer(1024));
          this.index = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('pcm-source', PCMSource);
