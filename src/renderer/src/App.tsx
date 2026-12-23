import { useEffect, useRef, useState } from 'react'
import type { TranslationInfo, VerseResult, PhraseResult, DisplayInfo } from '../../shared/types'
import { MicCapture } from './mic-capture'
import './operator.css'

const SHORTCUTS: { label: string; query: string }[] = [
  { label: 'John 3:16', query: 'john 3:16' },
  { label: 'Psalm 23', query: 'psalm 23' },
  { label: 'Romans 8:28', query: 'romans 8:28' },
  { label: '1 Cor 13:4-7', query: '1 corinthians 13:4-7' }
]

const PINNED_STORAGE_KEY = 'scripture-live-pinned'

function refLabel(v: VerseResult): string {
  return v.endVerse ? `${v.bookName} ${v.chapter}:${v.verse}-${v.endVerse}` : `${v.bookName} ${v.chapter}:${v.verse}`
}

function refKey(v: VerseResult): string {
  return `${v.translationCode}:${v.bookIndex}:${v.chapter}:${v.verse}:${v.endVerse ?? ''}`
}

function App(): React.JSX.Element {
  const [translations, setTranslations] = useState<TranslationInfo[]>([])
  const [translation, setTranslation] = useState('kjv')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<VerseResult[]>([])
  const [transcript, setTranscript] = useState('')
  const [detected, setDetected] = useState<VerseResult[]>([])
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [projectorOpen, setProjectorOpen] = useState(false)
  const [live, setLive] = useState<VerseResult | null>(null)
  const [black, setBlack] = useState(false)
  const [fontScale, setFontScale] = useState(1)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')

  const [pinned, setPinned] = useState<VerseResult[]>([])
  const [phraseQuery, setPhraseQuery] = useState('')
  const [phraseResults, setPhraseResults] = useState<PhraseResult[]>([])
  const phraseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refListRef = useRef<HTMLUListElement | null>(null)

  const [sttStatus, setSttStatus] = useState<'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'>('idle')
  const [sttInterim, setSttInterim] = useState('')
  const [sttError, setSttError] = useState<string | null>(null)
  const [sttListening, setSttListening] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [pendingDetections, setPendingDetections] = useState<VerseResult[]>([])
  const [hasApiKey, setHasApiKey] = useState(false)
  const [sttModel, setSttModelState] = useState('gemini-transcribe-live-1')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const micRef = useRef<MicCapture | null>(null)

  useEffect(() => {
    window.api.listTranslations().then(setTranslations)
    window.api.listDisplays().then(setDisplays)
    window.api.getProjectorState().then((s) => {
      setLive(s.verse)
      setBlack(!s.visible)
      setFontScale(s.fontScale ?? 1)
      setTheme(s.theme ?? 'dark')
    })
    const unsub = window.api.onOperatorProjectorState((s) => {
      setLive(s.verse)
      setBlack(!s.visible)
      setFontScale(s.fontScale ?? 1)
      setTheme(s.theme ?? 'dark')
    })
    try {
      const saved = localStorage.getItem(PINNED_STORAGE_KEY)
      if (saved) setPinned(JSON.parse(saved))
    } catch {
      // ignore corrupt storage
    }
    // Auto-open the projector on launch (prefers the secondary monitor, see
    // createProjectorWindow) so displaying a verse works immediately instead
    // of requiring the operator to manually pick a display first.
    window.api.openProjector().then(() => setProjectorOpen(true))
    return unsub
  }, [])

  useEffect(() => {
    window.api.getSettingsStatus().then((s) => {
      setHasApiKey(s.hasApiKey)
      setSttModelState(s.sttModel)
    })
    const unsubStatus = window.api.onSttStatus((status) => {
      setSttStatus(status as typeof sttStatus)
    })
    const unsubInterim = window.api.onSttInterim((text) => setSttInterim(text))
    const unsubFinal = window.api.onSttFinal(() => setSttInterim(''))
    const unsubDetected = window.api.onSttDetected((results) => {
      setPendingDetections((prev) => [...prev, ...results])
    })
    const unsubError = window.api.onSttError((message) => setSttError(message))
    return () => {
      unsubStatus()
      unsubInterim()
      unsubFinal()
      unsubDetected()
      unsubError()
    }
  }, [])

  useEffect(() => {
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinned))
  }, [pinned])

  useEffect(() => {
    const container = refListRef.current
    const el = container?.querySelector('.ref-row.selected') as HTMLElement | null
    // Scroll only the dropdown's own scrollbar. offsetTop is measured from
    // the nearest *positioned* ancestor, which climbs right past this <ul>
    // (nothing above it has position:relative), so it overshoots badly.
    // getBoundingClientRect() gives the row's position relative to the
    // dropdown's current viewport regardless of the offsetParent chain.
    if (container && el) {
      const delta = el.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTop += delta
    }
  }, [results])

  async function runSearch(q: string): Promise<void> {
    setQuery(q)
    if (!q.trim()) {
      setResults([])
      return
    }
    const r = await window.api.searchReference(q, translation)
    setResults(r)
  }

  function runPhraseSearch(q: string): void {
    setPhraseQuery(q)
    if (phraseTimer.current) clearTimeout(phraseTimer.current)
    if (q.trim().length < 4) {
      setPhraseResults([])
      return
    }
    phraseTimer.current = setTimeout(async () => {
      const r = await window.api.searchPhrase(q, translation)
      setPhraseResults(r)
    }, 250)
  }

  async function runDetect(): Promise<void> {
    const r = await window.api.detectFromTranscript(transcript, translation)
    setDetected(r)
  }

  async function display(v: VerseResult): Promise<void> {
    await window.api.displayVerse(
      { bookIndex: v.bookIndex, bookName: v.bookName, chapter: v.chapter, verse: v.verse, endVerse: v.endVerse },
      translation
    )
  }

  function displayTopMatch(): void {
    const target = results.find((r) => r.selected) ?? results[0]
    if (target) display(target)
  }

  function togglePin(v: VerseResult): void {
    const key = refKey(v)
    setPinned((prev) => {
      const exists = prev.some((p) => refKey(p) === key)
      if (exists) return prev.filter((p) => refKey(p) !== key)
      return [...prev, v]
    })
  }

  function isPinned(v: VerseResult): boolean {
    const key = refKey(v)
    return pinned.some((p) => refKey(p) === key)
  }

  async function toggleListening(): Promise<void> {
    if (sttListening) {
      micRef.current?.stop()
      micRef.current = null
      await window.api.sttStop()
      setSttListening(false)
      setSttInterim('')
      return
    }
    setSttError(null)
    const result = await window.api.sttStart()
    if (!result.ok) return
    const mic = new MicCapture()
    micRef.current = mic
    try {
      await mic.start((rms) => setMicLevel(rms))
      setSttListening(true)
    } catch (err) {
      setSttError(err instanceof Error ? err.message : 'Microphone access failed.')
      await window.api.sttStop()
    }
  }

  async function saveApiKey(): Promise<void> {
    if (!apiKeyInput.trim()) return
    const status = await window.api.setApiKey(apiKeyInput.trim())
    setHasApiKey(status.hasApiKey)
    setApiKeyInput('')
  }

  async function saveSttModel(model: string): Promise<void> {
    setSttModelState(model)
    await window.api.setSttModel(model)
  }

  function approveDetection(v: VerseResult, index: number): void {
    display(v)
    setPendingDetections((prev) => prev.filter((_, i) => i !== index))
  }

  function dismissDetection(index: number): void {
    setPendingDetections((prev) => prev.filter((_, i) => i !== index))
  }

  async function openProjector(displayId?: number): Promise<void> {
    await window.api.openProjector(displayId)
    setProjectorOpen(true)
  }

  function adjustFont(delta: number): void {
    window.api.setFontScale(Math.min(2, Math.max(0.5, fontScale + delta)))
  }

  function jumpVerses(count: number): void {
    window.api.navigate(count >= 0 ? 'next' : 'prev', Math.abs(count))
  }

  function changeTheme(t: 'dark' | 'light'): void {
    window.api.setProjectorTheme(t)
  }

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Scripture Live — Operator (MVP)</h1>
        <div className="toolbar-right">
          <label>
            Translation:{' '}
            <select
              value={translation}
              onChange={(e) => {
                setTranslation(e.target.value)
                window.api.setTranslation(e.target.value)
              }}
            >
              {translations.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => window.api.resetContextCarry()}>Reset context-carry</button>
        </div>
      </header>

      <div className="columns">
        <section className="col">
          <h2>Reference search</h2>
          <input
            placeholder='e.g. "John 3:16", "Romans 8:28-30"'
            value={query}
            onChange={(e) => runSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') displayTopMatch()
            }}
          />
          <div className="shortcuts">
            {SHORTCUTS.map((s) => (
              <button key={s.label} className="chip" onClick={() => runSearch(s.query)}>
                {s.label}
              </button>
            ))}
          </div>
          {results.length > 0 && (
            <ul className="ref-dropdown" ref={refListRef}>
              {results.map((r, i) => (
                <li
                  key={i}
                  className={`ref-row ${r.selected ? 'selected' : ''}`}
                  onClick={() => display(r)}
                >
                  <button
                    className={`pin-btn ${isPinned(r) ? 'pinned' : ''}`}
                    title={isPinned(r) ? 'Unpin' : 'Pin'}
                    onClick={(e) => {
                      e.stopPropagation()
                      togglePin(r)
                    }}
                  >
                    {isPinned(r) ? '★' : '☆'}
                  </button>
                  <div className="ref-row-body">
                    <span className="ref-row-label">{refLabel(r)}</span>
                    <span className="ref-row-text">{r.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h2 className="section-gap">Pinned scriptures ({pinned.length})</h2>
          {pinned.length === 0 && <p className="hint">Pin verses from search results to keep them within reach.</p>}
          <ul className="results">
            {pinned.map((r, i) => (
              <li key={i}>
                <div className="result-head">
                  <div className="ref">{refLabel(r)}</div>
                  <button className="pin-btn pinned" title="Unpin" onClick={() => togglePin(r)}>
                    ★
                  </button>
                </div>
                <div className="verse-text">{r.text}</div>
                <button onClick={() => display(r)}>Display</button>
              </li>
            ))}
          </ul>
        </section>

        <section className="col">
          <h2>Live speech-to-text (Gemini)</h2>
          <div className="stt-panel">
            <div className="stt-status-row">
              <span className={`stt-status-dot ${sttListening ? 'live' : ''}`} />
              <span className="stt-status-label">
                {sttListening
                  ? sttStatus === 'reconnecting'
                    ? 'Reconnecting…'
                    : 'Listening…'
                  : 'Stopped'}
              </span>
              <button onClick={toggleListening} disabled={!hasApiKey && !sttListening}>
                {sttListening ? 'Stop listening' : 'Start listening'}
              </button>
              {sttListening && (
                <span className="mic-meter">
                  <span className="mic-meter-fill" style={{ width: `${Math.min(100, micLevel * 400)}%` }} />
                </span>
              )}
            </div>
            {!hasApiKey && <p className="hint">No Gemini API key configured yet (see Settings below).</p>}
            {sttError && <p className="hint stt-error">{sttError}</p>}
            {sttInterim && <p className="stt-interim">{sttInterim}</p>}

            {pendingDetections.length > 0 && (
              <>
                <h2 className="section-gap">Pending detections ({pendingDetections.length})</h2>
                <ul className="results">
                  {pendingDetections.map((r, i) => (
                    <li key={i}>
                      <div className="ref">{refLabel(r)}</div>
                      <div className="verse-text">{r.text}</div>
                      <button onClick={() => approveDetection(r, i)}>Approve &amp; display</button>
                      <button onClick={() => dismissDetection(i)}>Dismiss</button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h2 className="section-gap">Settings</h2>
            <label className="topbar-field">
              <span>Gemini API key {hasApiKey ? '(configured)' : '(not set)'}</span>
              <input
                type="password"
                placeholder="Paste API key to save it"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
              />
            </label>
            <button onClick={saveApiKey}>Save key</button>
            <label className="topbar-field">
              <span>STT model</span>
              <input value={sttModel} onChange={(e) => saveSttModel(e.target.value)} />
            </label>
          </div>

          <h2 className="section-gap">Manual transcript test</h2>
          <textarea
            rows={3}
            placeholder="Type or paste a sermon sentence to test detection..."
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
          />
          <button onClick={runDetect}>Detect</button>
          <ul className="results">
            {detected.map((r, i) => (
              <li key={i}>
                <div className="ref">{refLabel(r)}</div>
                <div className="verse-text">{r.text}</div>
                <button onClick={() => display(r)}>Display</button>
              </li>
            ))}
          </ul>

          <h2 className="section-gap">Phrase search (local fuzzy match, no cloud AI)</h2>
          <input
            placeholder="e.g. was the word with God — at least 4 characters"
            value={phraseQuery}
            onChange={(e) => runPhraseSearch(e.target.value)}
          />
          {phraseQuery.trim().length > 0 && phraseQuery.trim().length < 4 && (
            <p className="hint">Type a few more characters…</p>
          )}
          {phraseResults.length > 0 && <p className="hint">{phraseResults.length} candidates</p>}
          <ul className="results">
            {phraseResults.map((r, i) => (
              <li key={i}>
                <div className="result-head">
                  <div className="ref">{refLabel(r)}</div>
                  <span className="score-badge">{r.score}%</span>
                  <button
                    className={`pin-btn ${isPinned(r) ? 'pinned' : ''}`}
                    title={isPinned(r) ? 'Unpin' : 'Pin'}
                    onClick={() => togglePin(r)}
                  >
                    {isPinned(r) ? '★' : '☆'}
                  </button>
                </div>
                <div className="verse-text">{r.text}</div>
                <button onClick={() => display(r)}>Display</button>
              </li>
            ))}
          </ul>
        </section>

        <section className="col">
          <h2>Projector</h2>
          {!projectorOpen && (
            <div>
              <p>Pick a display:</p>
              {displays.map((d) => (
                <button key={d.id} onClick={() => openProjector(d.id)}>
                  {d.label}
                </button>
              ))}
            </div>
          )}
          {projectorOpen && (
            <div className="projector-panel">
              <div className="projector-topbar">
                <label className="topbar-field">
                  <span>Theme</span>
                  <select value={theme} onChange={(e) => changeTheme(e.target.value as 'dark' | 'light')}>
                    <option value="dark">Classic Dark</option>
                    <option value="light">Minimal Light</option>
                  </select>
                </label>
                <label className="topbar-field">
                  <span>Translation</span>
                  <select
                    value={translation}
                    onChange={(e) => {
                      setTranslation(e.target.value)
                      window.api.setTranslation(e.target.value)
                    }}
                  >
                    {translations.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className={`black-toggle ${black ? 'active' : ''}`}
                  onClick={() => window.api.toggleBlack()}
                >
                  <span className="black-swatch" />
                  {black ? 'Show' : 'Black'}
                </button>
                <label className="topbar-field">
                  <span>Font size</span>
                  <span className="font-controls">
                    <button onClick={() => adjustFont(-0.05)}>A-</button>
                    <span className="font-pct">{Math.round(fontScale * 100)}%</span>
                    <button onClick={() => adjustFont(0.05)}>A+</button>
                  </span>
                </label>
              </div>

              <div className="projector-card">
                {live ? (
                  <>
                    <div className="projector-card-head">
                      <span className="projector-card-ref">{refLabel(live)}</span>
                      <span className="projector-card-translation">{live.translationCode.toUpperCase()}</span>
                    </div>
                    <div className="projector-card-text" style={{ fontSize: `${19 * fontScale}px` }}>
                      {live.text.replace(/^\d+\s/, '')}
                    </div>
                  </>
                ) : (
                  <em className="projector-card-empty">Nothing live</em>
                )}
              </div>

              <div className="projector-navrow">
                <button className="step-btn" onClick={() => jumpVerses(-5)} title="Back 5 verses">
                  -5
                </button>
                <button onClick={() => window.api.navigate('prev')}>◀ Prev</button>
                <span className="navrow-ref">{live ? refLabel(live) : '—'}</span>
                <button onClick={() => window.api.navigate('next')}>Next ▶</button>
                <button className="step-btn" onClick={() => jumpVerses(5)} title="Forward 5 verses">
                  +5
                </button>
              </div>

              <div className="projector-footer">
                <button onClick={() => window.api.closeProjector()}>Close projector</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

export default App
