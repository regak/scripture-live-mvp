// Normalizes the raw per-translation JSON (thiagobodruk/bible format) into
// a single, self-contained data file bundled with the app:
//   resources/bible/books.json      -- canonical 66-book metadata + aliases
//   resources/bible/kjv.json        -- { bookIndex: [ [verseText,...] chapters ] }
//   resources/bible/sw_sruv.json    -- same shape, Swahili Union Version
//
// Source data is public domain (KJV) / public domain (Swahili Union Version,
// via thiagobodruk/bible, sw_sruv). Run with: node scripts/build-bible-data.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')

// Canonical 66-book order (standard Protestant canon), with common spoken
// aliases/abbreviations used by the pattern-matching detection engine.
// NOTE: both raw JSON files use this exact same book order/count (66),
// verified against thiagobodruk/bible source, so we zip by index.
const BOOKS = [
  ['Genesis', ['gen', 'ge', 'gn']],
  ['Exodus', ['exo', 'ex', 'exod']],
  ['Leviticus', ['lev', 'lv']],
  ['Numbers', ['num', 'nu', 'nm', 'numb']],
  ['Deuteronomy', ['deut', 'dt', 'deu']],
  ['Joshua', ['josh', 'jos']],
  ['Judges', ['judg', 'jdg', 'jg']],
  ['Ruth', ['rut', 'rth']],
  ['1 Samuel', ['1 sam', '1sam', 'i samuel', 'first samuel', '1sa']],
  ['2 Samuel', ['2 sam', '2sam', 'ii samuel', 'second samuel', '2sa']],
  ['1 Kings', ['1 kgs', '1kgs', 'i kings', 'first kings', '1ki']],
  ['2 Kings', ['2 kgs', '2kgs', 'ii kings', 'second kings', '2ki']],
  ['1 Chronicles', ['1 chron', '1chr', 'i chronicles', 'first chronicles']],
  ['2 Chronicles', ['2 chron', '2chr', 'ii chronicles', 'second chronicles']],
  ['Ezra', ['ezr']],
  ['Nehemiah', ['neh']],
  ['Esther', ['est', 'esth']],
  ['Job', ['jb']],
  ['Psalms', ['psalm', 'ps', 'psa', 'pslm']],
  ['Proverbs', ['prov', 'pro', 'prv']],
  ['Ecclesiastes', ['eccl', 'ecc', 'qoh']],
  ['Song of Solomon', ['song', 'sos', 'canticles', 'song of songs']],
  ['Isaiah', ['isa', 'is']],
  ['Jeremiah', ['jer', 'je']],
  ['Lamentations', ['lam']],
  ['Ezekiel', ['ezek', 'eze', 'ezk']],
  ['Daniel', ['dan', 'dn']],
  ['Hosea', ['hos']],
  ['Joel', ['jl']],
  ['Amos', ['am']],
  ['Obadiah', ['obad', 'ob']],
  ['Jonah', ['jon']],
  ['Micah', ['mic', 'mc']],
  ['Nahum', ['nah', 'na']],
  ['Habakkuk', ['hab']],
  ['Zephaniah', ['zeph', 'zep']],
  ['Haggai', ['hag']],
  ['Zechariah', ['zech', 'zec']],
  ['Malachi', ['mal']],
  ['Matthew', ['matt', 'mt']],
  ['Mark', ['mrk', 'mk']],
  ['Luke', ['luk', 'lk']],
  ['John', ['jn', 'jhn']],
  ['Acts', ['act']],
  ['Romans', ['rom', 'rm']],
  ['1 Corinthians', ['1 cor', '1cor', 'i corinthians', 'first corinthians']],
  ['2 Corinthians', ['2 cor', '2cor', 'ii corinthians', 'second corinthians']],
  ['Galatians', ['gal']],
  ['Ephesians', ['eph']],
  ['Philippians', ['phil', 'php']],
  ['Colossians', ['col']],
  ['1 Thessalonians', ['1 thess', '1thess', 'i thessalonians', 'first thessalonians']],
  ['2 Thessalonians', ['2 thess', '2thess', 'ii thessalonians', 'second thessalonians']],
  ['1 Timothy', ['1 tim', '1tim', 'i timothy', 'first timothy']],
  ['2 Timothy', ['2 tim', '2tim', 'ii timothy', 'second timothy']],
  ['Titus', ['tit']],
  ['Philemon', ['philem', 'phm']],
  ['Hebrews', ['heb']],
  ['James', ['jas', 'jm']],
  ['1 Peter', ['1 pet', '1pet', 'i peter', 'first peter']],
  ['2 Peter', ['2 pet', '2pet', 'ii peter', 'second peter']],
  ['1 John', ['1 jn', '1jn', 'i john', 'first john']],
  ['2 John', ['2 jn', '2jn', 'ii john', 'second john']],
  ['3 John', ['3 jn', '3jn', 'iii john', 'third john']],
  ['Jude', ['jud']],
  ['Revelation', ['rev', 'apocalypse']]
]

// Single-chapter books: "verse 15" should resolve to chapter 1 without
// requiring "chapter 1" to be spoken (per ScriptureLive's parser notes).
const SINGLE_CHAPTER_BOOKS = new Set(['Obadiah', 'Philemon', '2 John', '3 John', 'Jude'])

function loadTranslation(path) {
  const raw = JSON.parse(readFileSync(path, 'utf-8'))
  if (raw.length !== 66) {
    throw new Error(`Expected 66 books, got ${raw.length} in ${path}`)
  }
  return raw
}

function main() {
  const kjvRaw = loadTranslation(join(root, 'data/raw/en_kjv.json'))
  const swRaw = loadTranslation(join(root, 'data/raw/sw_sruv.json'))

  const outDir = join(root, 'resources/bible')
  mkdirSync(outDir, { recursive: true })

  // books.json: canonical metadata, index-aligned with the per-translation files
  const books = BOOKS.map(([name, aliases], i) => ({
    index: i,
    name,
    aliases,
    chapterCount: kjvRaw[i].chapters.length,
    singleChapter: SINGLE_CHAPTER_BOOKS.has(name)
  }))
  writeFileSync(join(outDir, 'books.json'), JSON.stringify(books))

  function dump(raw, outName, translationCode, translationName) {
    const chapters = raw.map((book) => book.chapters)
    writeFileSync(
      join(outDir, outName),
      JSON.stringify({ code: translationCode, name: translationName, books: chapters })
    )
  }

  dump(kjvRaw, 'kjv.json', 'kjv', 'King James Version')
  dump(swRaw, 'sw_sruv.json', 'sw_sruv', 'Swahili Union Version (Revised)')

  console.log(`Wrote ${books.length} books metadata + 2 translations to ${outDir}`)
}

main()
