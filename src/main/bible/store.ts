/**
 * Bible data access layer: loads book metadata + translation texts bundled
 * in resources/bible, and resolves (book, chapter, verse[, endVerse]) to text.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BookMeta {
  index: number
  name: string
  aliases: string[]
  chapterCount: number
  singleChapter: boolean
}

export interface Translation {
  code: string
  name: string
  books: string[][][] // [bookIndex][chapterIndex][verseIndex] = text
}

export interface VerseRef {
  bookIndex: number
  bookName: string
  chapter: number
  verse: number
  endVerse?: number
}

export interface PhraseMatch {
  bookIndex: number
  bookName: string
  chapter: number
  verse: number
  text: string
  score: number // 0-100
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'is', 'are', 'was',
  'were', 'be', 'that', 'this', 'with', 'for', 'it', 'as', 'by', 'from', 'he', 'she',
  'they', 'i', 'you', 'we', 'his', 'her', 'them', 'but', 'not', 'shall', 'unto', 'thy'
])

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
}

/** All words in order, stopwords INCLUDED -- needed for phrase/adjacency scoring. */
function tokenizeAll(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

interface PhraseIndexEntry {
  bookIndex: number
  chapter: number
  verse: number
  text: string
  tokens: Set<string> // content words (stopwords stripped) -- bag-of-words coverage
  wordSeqStr: string // ' ' + full word sequence (stopwords included) + ' ' -- phrase/bigram matching
}

export class BibleStore {
  books: BookMeta[]
  private translations = new Map<string, Translation>()
  private phraseIndex = new Map<string, PhraseIndexEntry[]>()

  constructor(private resourcesDir: string) {
    this.books = JSON.parse(readFileSync(join(resourcesDir, 'bible', 'books.json'), 'utf-8'))
  }

  loadTranslation(code: string): Translation {
    const cached = this.translations.get(code)
    if (cached) return cached
    const t: Translation = JSON.parse(
      readFileSync(join(this.resourcesDir, 'bible', `${code}.json`), 'utf-8')
    )
    this.translations.set(code, t)
    return t
  }

  availableTranslations(): { code: string; name: string }[] {
    // Known bundled set for MVP; extend when more are added to resources/bible.
    return [
      { code: 'kjv', name: 'King James Version' },
      { code: 'sw_sruv', name: 'Swahili Union Version (Revised)' }
    ]
  }

  getVerseText(translationCode: string, ref: VerseRef): string | null {
    const t = this.loadTranslation(translationCode)
    const chapters = t.books[ref.bookIndex]
    if (!chapters) return null
    const verses = chapters[ref.chapter - 1]
    if (!verses) return null
    const end = ref.endVerse ?? ref.verse
    const picked: string[] = []
    for (let v = ref.verse; v <= end; v++) {
      const text = verses[v - 1]
      if (text) picked.push(`${v} ${text}`)
    }
    return picked.length ? picked.join(' ') : null
  }

  chapterCount(bookIndex: number): number {
    return this.books[bookIndex]?.chapterCount ?? 0
  }

  verseCount(translationCode: string, bookIndex: number, chapter: number): number {
    const t = this.loadTranslation(translationCode)
    return t.books[bookIndex]?.[chapter - 1]?.length ?? 0
  }

  /** All verses of one chapter, in order, for the reference-search chapter view. */
  getChapterVerses(translationCode: string, bookIndex: number, chapter: number): { verse: number; text: string }[] {
    const t = this.loadTranslation(translationCode)
    const verses = t.books[bookIndex]?.[chapter - 1] ?? []
    return verses
      .map((text, i) => ({ verse: i + 1, text }))
      .filter((v): v is { verse: number; text: string } => Boolean(v.text))
  }

  private buildPhraseIndex(code: string): PhraseIndexEntry[] {
    const cached = this.phraseIndex.get(code)
    if (cached) return cached
    const t = this.loadTranslation(code)
    const entries: PhraseIndexEntry[] = []
    t.books.forEach((chapters, bookIndex) => {
      chapters.forEach((verses, chapterIdx) => {
        verses.forEach((text, verseIdx) => {
          if (!text) return
          entries.push({
            bookIndex,
            chapter: chapterIdx + 1,
            verse: verseIdx + 1,
            text,
            tokens: new Set(tokenize(text)),
            wordSeqStr: ` ${tokenizeAll(text).join(' ')} `
          })
        })
      })
    })
    this.phraseIndex.set(code, entries)
    return entries
  }

  /**
   * Local fuzzy "paraphrase" search -- no network/cloud AI, pure in-process
   * scoring, cached per translation after first call. Blends three signals:
   *  - coverage (0-70pts): fraction of query content-words (stopwords
   *    stripped) present anywhere in the verse (bag-of-words)
   *  - adjacency (0-20pts): fraction of query word-BIGRAMS (stopwords
   *    included, so word order/connective words count) that appear
   *    consecutively in the verse, same order
   *  - exact phrase (0-10pts): the whole query appears verbatim as a
   *    substring of the verse
   * This lets an exact/near-exact match (e.g. "was the word with God" vs.
   * John 1:1) outrank verses that merely share the same two keywords in
   * unrelated order (pure bag-of-words search can't tell these apart).
   */
  searchPhrase(translationCode: string, query: string, limit = 12): PhraseMatch[] {
    const qTokens = Array.from(new Set(tokenize(query)))
    if (qTokens.length === 0) return []
    const qWordSeq = tokenizeAll(query)
    const qBigrams: string[] = []
    for (let i = 0; i < qWordSeq.length - 1; i++) qBigrams.push(`${qWordSeq[i]} ${qWordSeq[i + 1]}`)
    const qPhrase = ` ${qWordSeq.join(' ')} `

    const entries = this.buildPhraseIndex(translationCode)
    const scored: { entry: PhraseIndexEntry; score: number }[] = []
    for (const entry of entries) {
      let hits = 0
      for (const tok of qTokens) {
        if (entry.tokens.has(tok)) hits++
      }
      if (hits === 0) continue
      const coverage = hits / qTokens.length

      let bigramCoverage = 0
      if (qBigrams.length > 0) {
        let bigramHits = 0
        for (const bg of qBigrams) {
          if (entry.wordSeqStr.includes(` ${bg} `)) bigramHits++
        }
        bigramCoverage = bigramHits / qBigrams.length
      }

      const exactPhrase = qWordSeq.length > 1 && entry.wordSeqStr.includes(qPhrase)

      const score =
        qBigrams.length === 0
          ? coverage * 100
          : Math.min(100, coverage * 70 + bigramCoverage * 20 + (exactPhrase ? 10 : 0))

      scored.push({ entry, score })
    }
    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, limit).map(({ entry, score }) => ({
      bookIndex: entry.bookIndex,
      bookName: this.books[entry.bookIndex]?.name ?? '',
      chapter: entry.chapter,
      verse: entry.verse,
      text: entry.text,
      score: Math.round(score)
    }))
  }
}
