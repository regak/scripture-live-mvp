/**
 * Scripture context-carry: remembers the last detected book+chapter for a
 * TTL (default 3 minutes, matching ScriptureLive's "Genesis 18" -> "verse 23"
 * behavior) so bare "verse N" segments resolve without re-stating the book.
 */
export class ContextCarry {
  private bookIndex: number | null = null
  private chapter: number | null = null
  private expiresAt = 0

  constructor(private ttlMs = 3 * 60 * 1000) {}

  set(bookIndex: number, chapter: number): void {
    this.bookIndex = bookIndex
    this.chapter = chapter
    this.expiresAt = Date.now() + this.ttlMs
  }

  get(): { bookIndex: number; chapter: number } | undefined {
    if (this.bookIndex === null || this.chapter === null) return undefined
    if (Date.now() > this.expiresAt) return undefined
    return { bookIndex: this.bookIndex, chapter: this.chapter }
  }

  reset(): void {
    this.bookIndex = null
    this.chapter = null
    this.expiresAt = 0
  }
}
