// SYNTHETIC fixtures. Every name, number and lyric below is invented for tests; none is real hymn data.
import type { HymnCatalogue, LibraryRef, RightsRecord } from '../types.ts';

export const SHA_A = 'a'.repeat(64);
export const SHA_B = 'b'.repeat(64);
export const LIBRARY: LibraryRef[] = [
  { id: 'lib-a', sha256: SHA_A },
  { id: 'lib-b', sha256: SHA_B },
];

function rights(id: string, subjectType: RightsRecord['subjectType'], subjectId: string, status: RightsRecord['status'], uses: Partial<RightsRecord['uses']>, extra: Partial<RightsRecord> = {}): RightsRecord {
  return {
    id,
    subjectType,
    subjectId,
    status,
    licence: null,
    licenceUrl: null,
    evidenceRef: null,
    notice: null,
    source: 'synthetic test source',
    uses: { listMetadata: true, showFirstLine: false, showFullLyrics: false, publishScore: false, ...uses },
    ...extra,
  };
}

/** A fresh synthetic catalogue that passes validation with `LIBRARY`. */
export function syntheticCatalogue(): HymnCatalogue {
  return {
    schemaVersion: 1,
    dataVersion: '2026-01-01',
    editions: [
      { id: 'ed-one', shortName: 'Book One', title: 'Synthetic Book One', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'synthetic', rightsStatus: 'licensed' },
      { id: 'ed-two', shortName: 'Book Two', title: 'Synthetic Book Two', publisher: null, year: null, version: null, language: 'en', sourceEvidence: 'synthetic', rightsStatus: 'licensed' },
    ],
    editionEntries: [
      { editionId: 'ed-one', number: '5', hymnId: 'syn-alpha', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
      { editionId: 'ed-one', number: '12a', hymnId: 'syn-beta', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
      { editionId: 'ed-two', number: '17', hymnId: 'syn-alpha', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
      { editionId: 'ed-two', number: '5', hymnId: 'syn-beta', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
      { editionId: 'ed-two', number: '9', hymnId: 'syn-gamma', printedTitle: null, printedFirstLine: null, tuneRefs: [] },
    ],
    hymns: [
      { id: 'syn-alpha', title: 'Synthetic Alpha', altTitles: ['Alpha Prime'], firstLine: 'Synthetic alpha first line', lyrics: 'Synthetic verse one\nA zebra crossed the river\nSynthetic verse three', language: 'en', author: 'A. Author', topics: ['praise'], metre: '8.7.8.7' },
      { id: 'syn-beta', title: 'Synthetic Béta', altTitles: [], firstLine: 'Beta opening words', language: 'en', author: null, topics: [], metre: '8.7.8.7 D' },
      { id: 'syn-gamma', title: 'Synthetic Gamma', altTitles: [], firstLine: null, language: 'yo', author: null, topics: ['harvest'], metre: null },
      { id: 'syn-delta', title: 'Synthetic Delta', altTitles: [], firstLine: null, language: 'en', author: null, topics: [], metre: null },
    ],
    tunes: [
      { id: 'syn-tune-one', name: 'SYNTHETIC ONE', altNames: ['Tune Uno'], composer: 'C. Composer', metre: '8.7.8.7' },
      { id: 'syn-tune-two', name: 'Synthetic Two', altNames: [], composer: null, metre: null },
    ],
    associations: [
      { id: 'a1', hymnId: 'syn-alpha', tuneId: 'syn-tune-one', role: 'primary', verses: 'all', editionId: null, source: { name: 'synthetic', url: null, note: 'invented' }, verification: 'source-stated', notes: null },
      { id: 'a2', hymnId: 'syn-alpha', tuneId: 'syn-tune-two', role: 'alternative', verses: '2,3', editionId: null, source: { name: 'synthetic', url: null, note: 'invented' }, verification: 'unverified', notes: null },
      { id: 'a3', hymnId: 'syn-beta', tuneId: 'syn-tune-one', role: 'primary', verses: null, editionId: 'ed-one', source: { name: 'synthetic', url: null, note: 'invented' }, verification: 'source-stated', notes: null },
    ],
    scores: [
      { id: 'sc-alpha', hymnId: 'syn-alpha', tuneId: 'syn-tune-one', arrangement: 'SATB', key: 'C major', version: 'v1', format: 'MXL', libraryEntryId: 'lib-a', file: 'a.mxl', sha256: SHA_A, playable: true },
      { id: 'sc-beta', hymnId: 'syn-beta', tuneId: null, arrangement: null, key: 'D major', version: 'v1', format: 'MusicXML', libraryEntryId: 'lib-b', file: 'b.musicxml', sha256: SHA_B, playable: false },
    ],
    topics: [
      { id: 'praise', name: 'Praise', source: 'synthetic' },
      { id: 'harvest', name: 'Harvest', source: 'synthetic' },
    ],
    rights: [
      rights('r-alpha', 'hymn-text', 'syn-alpha', 'public-domain-verified', { showFirstLine: true, showFullLyrics: true }),
      rights('r-beta', 'hymn-text', 'syn-beta', 'licensed', { showFirstLine: true }, { licence: 'CC BY 3.0', licenceUrl: 'https://example.test/by' }),
      rights('r-gamma', 'hymn-text', 'syn-gamma', 'unknown', {}),
      rights('r-delta', 'hymn-text', 'syn-delta', 'restricted', {}),
      rights('r-sc-alpha', 'score', 'sc-alpha', 'public-domain-verified', { publishScore: true }),
      rights('r-sc-beta', 'score', 'sc-beta', 'unknown', {}),
      rights('r-ed-one', 'edition-listing', 'ed-one', 'licensed', {}, { licence: 'MIT', licenceUrl: 'https://example.test/mit' }),
      rights('r-ed-two', 'edition-listing', 'ed-two', 'licensed', {}, { licence: 'MIT', licenceUrl: 'https://example.test/mit' }),
    ],
    verifications: [
      { subjectType: 'score', subjectId: 'sc-alpha', field: 'score', checker: 'synthetic', date: '2026-01-01', result: 'pass', notes: 'synthetic' },
    ],
  };
}
