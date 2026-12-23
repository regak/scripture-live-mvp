/**
 * Gemini Live API client (gemini-transcribe-live-1) over WebSocket.
 * Runs entirely in the MAIN process so the API key never has to be sent
 * to the renderer. Audio chunks arrive from the renderer via IPC and are
 * forwarded here; transcript events are emitted back out via EventEmitter
 * and re-broadcast to renderer windows by ipc.ts.
 *
 * Protocol (verified against Google's docs, Dec 2024):
 *  - wss://generativelanguage.googleapis.com/ws/.../BidiGenerateContent?key=API_KEY
 *  - First message: { setup: { model: 'models/gemini-transcribe-live-1',
 *      generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: {} } }
 *  - Audio frames: { realtimeInput: { audio: { data: base64Pcm, mimeType: 'audio/pcm;rate=16000' } } }
 *  - Server sends serverContent.interimInputTranscription.text (partial,
 *    in-place updates) and serverContent.inputTranscription.text (finalized
 *    segment -- this is what gets fed to the pattern engine).
 *  - Sessions cap at ~10 minutes; this client proactively cycles the
 *    connection a bit before that so long services don't go silent.
 */
import WebSocket, { type RawData } from 'ws'
import { EventEmitter } from 'node:events'

const ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'

// A few hundred ms of audio may be lost during the reconnect gap -- an
// accepted tradeoff for this MVP rather than implementing full session
// resumption tokens.
const SESSION_RENEW_MS = 9 * 60 * 1000
const RECONNECT_DELAY_MS = 500

export type SttStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export class GeminiLiveClient extends EventEmitter {
  private ws: WebSocket | null = null
  private renewTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false

  constructor(
    private apiKey: string,
    private model: string
  ) {
    super()
  }

  start(): void {
    this.stopped = false
    this.connect()
  }

  private connect(): void {
    this.emit('status', 'connecting' satisfies SttStatus)
    const url = `${ENDPOINT}?key=${encodeURIComponent(this.apiKey)}`
    const ws = new WebSocket(url)
    this.ws = ws

    ws.on('open', () => {
      const setupMessage = {
        setup: {
          model: `models/${this.model}`,
          generationConfig: { responseModalities: ['TEXT'] },
          inputAudioTranscription: {}
        }
      }
      ws.send(JSON.stringify(setupMessage))
      this.emit('status', 'open' satisfies SttStatus)
      this.scheduleRenewal()
    })

    ws.on('message', (data: RawData) => {
      try {
        const msg = JSON.parse(data.toString())
        const sc = msg.serverContent
        const interim = sc?.interimInputTranscription?.text
        const final = sc?.inputTranscription?.text
        if (interim) this.emit('interim', interim as string)
        if (final) this.emit('final', final as string)
      } catch {
        // Ignore malformed/irrelevant frames (e.g. keepalives).
      }
    })

    ws.on('error', (err: Error) => {
      this.emit('error', err.message)
    })

    ws.on('close', () => {
      if (this.renewTimer) {
        clearTimeout(this.renewTimer)
        this.renewTimer = null
      }
      if (this.stopped) {
        this.emit('status', 'closed' satisfies SttStatus)
        return
      }
      this.emit('status', 'reconnecting' satisfies SttStatus)
      setTimeout(() => {
        if (!this.stopped) this.connect()
      }, RECONNECT_DELAY_MS)
    })
  }

  private scheduleRenewal(): void {
    if (this.renewTimer) clearTimeout(this.renewTimer)
    this.renewTimer = setTimeout(() => {
      // Proactively cycle the session before Gemini's ~10-minute session cap.
      this.ws?.close()
    }, SESSION_RENEW_MS)
  }

  /** One chunk of raw 16-bit PCM audio, base64-encoded, mono. */
  sendAudio(base64Pcm: string, sampleRate = 16000): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: { data: base64Pcm, mimeType: `audio/pcm;rate=${sampleRate}` }
        }
      })
    )
  }

  stop(): void {
    this.stopped = true
    if (this.renewTimer) {
      clearTimeout(this.renewTimer)
      this.renewTimer = null
    }
    this.ws?.close()
    this.ws = null
  }
}
