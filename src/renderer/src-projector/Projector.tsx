import { useEffect, useState } from 'react'
import type { ProjectorState } from '../../shared/types'

function refLabel(state: ProjectorState): string {
  if (!state.verse) return ''
  const { bookName, chapter, verse, endVerse } = state.verse
  return endVerse ? `${bookName} ${chapter}:${verse}-${endVerse}` : `${bookName} ${chapter}:${verse}`
}

export function Projector(): React.JSX.Element {
  const [state, setState] = useState<ProjectorState>({
    visible: true,
    verse: null,
    fontScale: 1,
    theme: 'dark'
  })

  useEffect(() => {
    window.api.getProjectorState().then(setState)
    const unsubscribe = window.api.onProjectorState(setState)
    return unsubscribe
  }, [])

  const theme = state.theme ?? 'dark'
  const fontScale = state.fontScale ?? 1
  const isLight = theme === 'light'

  if (!state.visible || !state.verse) {
    return <div style={{ width: '100vw', height: '100vh', background: isLight ? '#e9e6df' : '#000' }} />
  }

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        background: isLight ? '#e9e6df' : '#000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
        position: 'relative'
      }}
    >
      <div
        style={{
          background: isLight ? '#f7f3ea' : 'transparent',
          color: isLight ? '#1b2240' : '#fff',
          borderRadius: isLight ? 24 : 0,
          boxShadow: isLight ? '0 10px 40px rgba(0,0,0,0.15)' : 'none',
          fontFamily: isLight
            ? '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
            : '"Georgia", "Times New Roman", serif',
          padding: isLight ? '5vh 6vw' : '6vh 8vw',
          maxWidth: '90vw',
          boxSizing: 'border-box',
          textAlign: 'center'
        }}
      >
        <div
          style={{
            fontSize: `${2.2 * fontScale}vw`,
            letterSpacing: '0.05em',
            color: isLight ? '#8a6d3b' : '#e8c468',
            marginBottom: '2.5vh',
            textTransform: 'uppercase'
          }}
        >
          {refLabel(state)}
        </div>
        <div style={{ fontSize: `${4 * fontScale}vw`, lineHeight: 1.4 }}>
          {state.verse.text.replace(/^\d+\s/, '')}
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: '4vh',
          right: '5vw',
          fontSize: '1.1vw',
          color: isLight ? '#999' : '#888'
        }}
      >
        {state.verse.translationName}
      </div>
    </div>
  )
}
