/**
 * Pattern engine: detects explicit scripture references in transcript text
 * using book-name/alias matching + chapter:verse parsing. This is the <500ms
 * local path — no network, no AI. Mirrors the "Pattern engine" feature from
 * ScriptureLive's spec: book aliases, ordinal/spoken numbers, context-carry,
 * single-chapter-book shortcuts, ambiguous-name guard.
 */
import type { BookMeta } from './store'

export interface DetectedReference {
  bookIndex: number
  bookName: string
  chapter: number
  verse: number
  endVerse?: number
  matchedText: string
  confidence: 'high'
  source: 'pattern'
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5
}

// Spoken-number parser: "twenty three" -> 23 (tens+ones combine), but
// "thirteen four" -> [13, 4] as two SEPARATE numbers (teens don't absorb a
// trailing ones word). Returns every number phrase found, in order, so
// callers can assign the first to chapter and the second to verse.
function parseSpokenNumberPhrases(words: string[]): number[] {
  const phrases: number[] = []
  let current: number | null = null
  for (const raw of words) {
    const n = WORD_NUMBERS[raw.toLowerCase()]
    if (n === undefined) {
      if (current !== null) phrases.push(current)
      current = null
      continue
    }
    if (current !== null && current % 10 === 0 && current >= 20 && n >= 1 && n <= 9) {
      // "twenty" + "three" -> 23
      current += n
    } else {
      if (current !== null) phrases.push(current)
      current = n
    }
  }
  if (current !== null) phrases.push(current)
  return phrases
}

function parseSpokenNumber(words: string[]): number | null {
  const phrases = parseSpokenNumberPhrases(words)
  return phrases.length ? phrases[0] : null
}

const ORDINAL_PREFIX: Record<string, string> = {
  first: '1',
  second: '2',
  third: '3',
  i: '1',
  ii: '2',
  iii: '3'
}

interface CompiledAlias {
  pattern: string // lowercase, space-normalized
  book: BookMeta
}

export class PatternEngine {
  private aliases: CompiledAlias[] = []
  private bookRegex: RegExp

  constructor(private books: BookMeta[]) {
    for (const book of books) {
      const base = book.name.toLowerCase()
      this.aliases.push({ pattern: base, book })
      for (const alias of book.aliases) {
        this.aliases.push({ pattern: alias.toLowerCase(), book })
      }
      // Ordinal-prefixed books ("1 Samuel") also spoken as "first Samuel" /
      // "one Samuel" / "i Samuel" -- add those as additional aliases.
      const m = base.match(/^([123])\s+(.*)$/)
      if (m) {
        const [, digit, rest] = m
        const spokenOrdinals: Record<string, string[]> = {
          '1': ['first', 'one', 'i'],
          '2': ['second', 'two', 'ii'],
          '3': ['third', 'three', 'iii']
        }
        for (const word of spokenOrdinals[digit] ?? []) {
          this.aliases.push({ pattern: `${word} ${rest}`, book })
        }
      }
    }
    // Longest pattern first so "1 corinthians" matches before "corinthians"-less.
    this.aliases.sort((a, b) => b.pattern.length - a.pattern.length)
    const escaped = this.aliases.map((a) => a.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    this.bookRegex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi')
  }

  /**
   * Scan a transcript segment for references. `contextBook` is the carried
   * book/chapter from a prior "turn to Genesis 18" — used when the segment
   * contains only a bare "verse N" with no book name.
   */
  detect(
    text: string,
    context?: { bookIndex: number; chapter: number }
  ): DetectedReference[] {
    const results: DetectedReference[] = []
    const lower = text.toLowerCase()

    this.bookRegex.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = this.bookRegex.exec(lower))) {
      const matchedAlias = this.aliases.find((a) => a.pattern === m![1])
      if (!matchedAlias) continue

      // Ambiguous-name guard: skip common-name books (Mark, John, James, Luke,
      // Acts) when followed by a verb/possessive that suggests a person, not
      // a scripture reference, and there's no chapter:verse evidence nearby.
      const AMBIGUOUS = new Set(['mark', 'john', 'james', 'luke'])
      const rest = lower.slice(m.index + m[0].length, m.index + m[0].length + 40)
      const hasNumberNearby = /\d/.test(rest) || /\b(chapter|verse)\b/.test(rest)
      if (AMBIGUOUS.has(matchedAlias.pattern) && !hasNumberNearby) {
        const personVerbs = /^\s*(told|said|says|asked|is|was|replied|texted|called)\b/
        if (personVerbs.test(rest)) continue
      }

      const ref = this.parseChapterVerse(lower, m.index + m[0].length, matchedAlias.book)
      if (ref) {
        results.push({
          ...ref,
          matchedText: text.slice(m.index, m.index + m[0].length + 20).trim(),
          confidence: 'high',
          source: 'pattern'
        })
      }
    }

    // Bare "verse N" (context-carry): only fires if nothing else matched and
    // a live context book/chapter exists.
    if (results.length === 0 && context) {
      const bareVerse = lower.match(/\bverse\s+(?:number\s+)?([\w\s-]{1,20}?)\b(?=[\s.,;!?]|$)/)
      if (bareVerse) {
        const n = this.parseNumberToken(bareVerse[1])
        if (n) {
          const book = this.books[context.bookIndex]
          results.push({
            bookIndex: context.bookIndex,
            bookName: book.name,
            chapter: context.chapter,
            verse: n,
            matchedText: bareVerse[0],
            confidence: 'high',
            source: 'pattern'
          })
        }
      }
    }

    return results
  }

  private parseNumberToken(token: string): number | null {
    const clean = token.trim()
    const digit = clean.match(/^\d+$/)
    if (digit) return parseInt(clean, 10)
    const words = clean.split(/\s+/).filter(Boolean)
    return parseSpokenNumber(words)
  }

  /**
   * Parses "3:16", "3 16", "three sixteen", "verse 15" (single-chapter book)
   * immediately following a book-name match.
   */
  private parseChapterVerse(
    lower: string,
    fromIndex: number,
    book: BookMeta
  ): Omit<DetectedReference, 'matchedText' | 'confidence' | 'source'> | null {
    const window = lower.slice(fromIndex, fromIndex + 60)

    // Strip filler words / stutters ("chapter chapter 2", "chapter number 6").
    const cleaned = window.replace(/\b(chapter|chapter)\s+(chapter|number)\b/g, 'chapter')

    if (book.singleChapter) {
      // "Obadiah verse 15" / "Obadiah 15" -> chapter 1, verse 15.
      const vm = cleaned.match(/^\s*(?:verse\s+)?(\d+)/)
      if (vm) {
        return { bookIndex: book.index, bookName: book.name, chapter: 1, verse: parseInt(vm[1], 10) }
      }
      return null
    }

    // "3:16" / "3.16" / "3,16"
    const colonMatch = cleaned.match(/^\s*(\d+)\s*[:.,]\s*(\d+)(?:\s*(?:-|to)\s*(\d+))?/)
    if (colonMatch) {
      const [, ch, v, endV] = colonMatch
      return {
        bookIndex: book.index,
        bookName: book.name,
        chapter: parseInt(ch, 10),
        verse: parseInt(v, 10),
        endVerse: endV ? parseInt(endV, 10) : undefined
      }
    }

    // "chapter 3 verse 16" / "3 verse 16"
    const verboseMatch = cleaned.match(
      /^\s*(?:chapter\s+)?(\d+)\s+verse\s+(\d+)(?:\s*(?:-|to)\s*(\d+))?/
    )
    if (verboseMatch) {
      const [, ch, v, endV] = verboseMatch
      return {
        bookIndex: book.index,
        bookName: book.name,
        chapter: parseInt(ch, 10),
        verse: parseInt(v, 10),
        endVerse: endV ? parseInt(endV, 10) : undefined
      }
    }

    // Bare "chapter verse" as two space-separated digits with no keyword,
    // e.g. "Acts 1 3" -> chapter 1, verse 3 (common when typing a search box
    // reference rather than speaking it).
    const digitPair = cleaned.match(/^\s*(\d+)\s+(\d+)(?:\s*(?:-|to)\s*(\d+))?\b/)
    if (digitPair) {
      const [, ch, v, endV] = digitPair
      return {
        bookIndex: book.index,
        bookName: book.name,
        chapter: parseInt(ch, 10),
        verse: parseInt(v, 10),
        endVerse: endV ? parseInt(endV, 10) : undefined
      }
    }

    // Just "chapter 18" with no verse -- treat verse as 1 (context-carry will
    // pick up later "verse N" segments against this chapter).
    const chapterOnly = cleaned.match(/^\s*chapter\s+(\d+)\b/)
    if (chapterOnly) {
      return { bookIndex: book.index, bookName: book.name, chapter: parseInt(chapterOnly[1], 10), verse: 1 }
    }

    // Bare "Psalms 23" (no "chapter" keyword) -- a lone number right after
    // the book name is the chapter.
    const bareChapter = cleaned.match(/^\s*(\d+)\b(?!\s*[:.,])/)
    if (bareChapter) {
      return { bookIndex: book.index, bookName: book.name, chapter: parseInt(bareChapter[1], 10), verse: 1 }
    }

    // Spoken numbers: "thirteen four" -> chapter 13, verse 4. Only look at
    // the first few words right after the book name to avoid picking up
    // unrelated numbers later in the sentence.
    const wordTokens = cleaned
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6)
    const phrases = parseSpokenNumberPhrases(wordTokens)
    if (phrases.length >= 2) {
      return { bookIndex: book.index, bookName: book.name, chapter: phrases[0], verse: phrases[1] }
    }
    if (phrases.length === 1) {
      return { bookIndex: book.index, bookName: book.name, chapter: phrases[0], verse: 1 }
    }

    return null
  }
}

export { parseSpokenNumber, parseSpokenNumberPhrases, ORDINAL_PREFIX }
