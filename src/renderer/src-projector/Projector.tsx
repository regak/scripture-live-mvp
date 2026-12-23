import { useEffect, useState } from 'react'
import type { ProjectorState } from '../../shared/types'

const styles: Record<string, React.CSSProperties> = {
  root: {
    width: '100vw',
    height: '100vh',
    background: '#000',
    color: '#fff',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: '"Georgia", "Times New Roman", serif',
    padding: '6vh 8vw',
    boxSizing: 'border-box',
    textAlign: 'center'
  },
  reference: {
    fontSize: '2.2vw',
    letterSpacing: '0.05em',
    color: '#e8c468',
    marginBottom: '2.5vh',
    textTransform: 'uppercase'
  },
  text: {
    fontSize: '4vw',
    lineHeight: 1.4,
    maxWidth: '90%'
  },
  translation: {
    position: 'absolute',
    bottom: '4vh',
    right: '5vw',
    fontSize: '1.1vw',
    color: '#888'
  }
}

function refLabel(state: ProjectorState): string {
  if (!state.verse) return ''
  const { bookName, chapter, verse, endVerse } = state.verse
  return endVerse ? `${bookName} ${chapter}:${verse}-${endVerse}` : `${bookName} ${chapter}:${verse}`
}

export function Projector(): React.JSX.Element {
  const [state, setState] = useState<ProjectorState>({ visible: true, verse: null })

  useEffect(() => {
    window.api.getProjectorState().then(setState)
    const unsubscribe = window.api.onProjectorState(setState)
    return unsubscribe
  }, [])

  if (!state.visible || !state.verse) {
    return <div style={styles.root} />
  }

  return (
    <div style={styles.root}>
      <div style={styles.reference}>{refLabel(state)}</div>
      <div style={styles.text}>{state.verse.text.replace(/^\d+\s/, '')}</div>
      <div style={styles.translation}>{state.verse.translationName}</div>
    </div>
  )
}
