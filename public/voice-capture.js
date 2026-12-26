// Runs in the browser's audio thread: hands the microphone's sound to voice-ui.js in small pieces.
class InboxPilotCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(1024); this.used = 0; }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) for (let i = 0; i < channel.length; i++) {
      this.buffer[this.used++] = channel[i];
      if (this.used === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.used = 0; }
    }
    return true;
  }
}
registerProcessor('inboxpilot-capture', InboxPilotCapture);
