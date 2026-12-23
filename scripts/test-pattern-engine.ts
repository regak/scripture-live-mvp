/**
 * Quick manual test harness for the pattern engine + context-carry, run
 * directly via tsx (no Electron needed). Not a formal test suite yet --
 * exercises the real-world speech-handling cases from the ScriptureLive spec.
 */
import { BibleStore } from '../src/main/bible/store'
import { PatternEngine } from '../src/main/bible/pattern-engine'
import { ContextCarry } from '../src/main/bible/context-carry'
import { join } from 'node:path'

const store = new BibleStore(join(__dirname, '..', 'resources'))
const engine = new PatternEngine(store.books)
const carry = new ContextCarry()

interface Case {
  text: string
  expect: string // human-readable description for the console
}

const cases: Case[] = [
  { text: 'Turn with me to John 3:16', expect: 'John 3:16' },
  { text: 'Let us look at first Corinthians thirteen four', expect: '1 Corinthians 13:4' },
  { text: 'Psalms 23', expect: 'Psalms 23:1 (chapter-only)' },
  { text: 'Mark told me a story about his childhood', expect: 'NO MATCH (ambiguous-name guard)' },
  { text: 'In the book of Mark chapter 4 verse 9 it is written', expect: 'Mark 4:9' },
  { text: 'Obadiah verse 15', expect: 'Obadiah 1:15 (single-chapter book)' },
  { text: 'Romans 8:28-30', expect: 'Romans 8:28-30 (range)' }
]

console.log('--- Pattern engine checks ---')
for (const c of cases) {
  const results = engine.detect(c.text)
  console.log(`"${c.text}"`)
  console.log(`  expect: ${c.expect}`)
  console.log(`  got:    ${JSON.stringify(results.map((r) => ({ b: r.bookName, c: r.chapter, v: r.verse, ev: r.endVerse })))}`)
}

console.log('\n--- Context-carry check ---')
const turnResult = engine.detect('Turn to Genesis chapter 18')
console.log('Turn to Genesis chapter 18 ->', turnResult)
if (turnResult[0]) carry.set(turnResult[0].bookIndex, turnResult[0].chapter)
const bare1 = engine.detect('look at verse 23', carry.get())
console.log('verse 23 (with carry) ->', bare1)
const bare2 = engine.detect('and now verse 32', carry.get())
console.log('verse 32 (with carry) ->', bare2)

console.log('\n--- Verse text lookup check ---')
if (turnResult[0]) {
  const text = store.getVerseText('kjv', { ...bare1[0] })
  console.log('Genesis 18:23 KJV ->', text)
  const swText = store.getVerseText('sw_sruv', { ...bare1[0] })
  console.log('Genesis 18:23 Swahili ->', swText)
}
