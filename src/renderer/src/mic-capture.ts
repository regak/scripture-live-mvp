/**
 * Captures microphone audio, resamples to 16kHz mono, converts to 16-bit
 * PCM, and streams base64-encoded chunks to the main-process Gemini Live
 * client via window.api.sttSendAudioChunk. The API key never touches this
 * module -- it only ever sends raw audio out and lets main handle the
 * WebSocket connection.
 */
const SAMPLE_RATE = 16000
const CHUNK_SAMPLES = 2048 // ~128ms per chunk at 16kHz

// Inline AudioWorkletProcessor source -- loaded via a Blob URL so we don't
// need a separate bundled asset path through electron-vite.
const WORKLET_SOURCE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0]
    if (input && input[0]) {
      this.port.postMessage(input[0].slice())
    }
    return true
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor)
`

export class MicCapture {
  private audioContext: AudioContext | null = null
  private stream: MediaStream | null = null
  private workletNode: AudioWorkletNode | null = null
  private pending: number[] = []

  async start(onLevel?: (rms: number) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
    })
    this.audioContext = new AudioContext({ sampleRate: SAMPLE_RATE })
    const blobUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }))
    try {
      await this.audioContext.audioWorklet.addModule(blobUrl)
    } finally {
      URL.revokeObjectURL(blobUrl)
    }

    const source = this.audioContext.createMediaStreamSource(this.stream)
    this.workletNode = new AudioWorkletNode(this.audioContext, 'pcm-capture-processor')
    this.workletNode.port.onmessage = (e: MessageEvent<Float32Array>) => this.handleFrame(e.data, onLevel)
    // Intentionally NOT connected to destination -- we don't want mic audio
    // played back out of the speakers (feedback).
    source.connect(this.workletNode)
  }

  private handleFrame(frame: Float32Array, onLevel?: (rms: number) => void): void {
    if (onLevel) {
      let sum = 0
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
      onLevel(Math.sqrt(sum / frame.length))
    }
    for (let i = 0; i < frame.length; i++) this.pending.push(frame[i])
    while (this.pending.length >= CHUNK_SAMPLES) {
      this.flush(this.pending.splice(0, CHUNK_SAMPLES))
    }
  }

  private flush(samples: number[]): void {
    const pcm16 = new Int16Array(samples.length)
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]))
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    const bytes = new Uint8Array(pcm16.buffer)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    const base64 = btoa(binary)
    window.api.sttSendAudioChunk(base64, SAMPLE_RATE)
  }

  stop(): void {
    this.workletNode?.disconnect()
    this.workletNode = null
    this.audioContext?.close()
    this.audioContext = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.pending = []
  }
}
