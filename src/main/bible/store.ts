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

export class BibleStore {
  books: BookMeta[]
  private translations = new Map<string, Translation>()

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
}
