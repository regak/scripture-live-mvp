import { useEffect, useState } from 'react'
import type { TranslationInfo, VerseResult, DisplayInfo } from '../../shared/types'
import './operator.css'

function refLabel(v: VerseResult): string {
  return v.endVerse ? `${v.bookName} ${v.chapter}:${v.verse}-${v.endVerse}` : `${v.bookName} ${v.chapter}:${v.verse}`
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

  useEffect(() => {
    window.api.listTranslations().then(setTranslations)
    window.api.listDisplays().then(setDisplays)
    window.api.getProjectorState().then((s) => {
      setLive(s.verse)
      setBlack(!s.visible)
    })
    const unsub = window.api.onOperatorProjectorState((s) => {
      setLive(s.verse)
      setBlack(!s.visible)
    })
    return unsub
  }, [])

  async function runSearch(q: string): Promise<void> {
    setQuery(q)
    if (!q.trim()) {
      setResults([])
      return
    }
    const r = await window.api.searchReference(q, translation)
    setResults(r)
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

  async function openProjector(displayId?: number): Promise<void> {
    await window.api.openProjector(displayId)
    setProjectorOpen(true)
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
          />
          <ul className="results">
            {results.map((r, i) => (
              <li key={i}>
                <div className="ref">{refLabel(r)}</div>
                <div className="verse-text">{r.text}</div>
                <button onClick={() => display(r)}>Display</button>
              </li>
            ))}
          </ul>
        </section>

        <section className="col">
          <h2>Live transcript (manual test input — Phase 2 wires real STT here)</h2>
          <textarea
            rows={4}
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
            <div className="projector-controls">
              <div className="now-live">
                {live ? (
                  <>
                    <div className="ref">{refLabel(live)}</div>
                    <div className="verse-text">{live.text}</div>
                  </>
                ) : (
                  <em>Nothing live</em>
                )}
              </div>
              <div className="nav-buttons">
                <button onClick={() => window.api.navigate('prev')}>◀ Prev verse</button>
                <button onClick={() => window.api.navigate('next')}>Next verse ▶</button>
                <button onClick={() => window.api.toggleBlack()}>
                  {black ? 'Show' : 'Black screen'}
                </button>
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
