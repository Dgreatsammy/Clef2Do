// Shared by the catalogue generator and the catalogue test: reads the facts of one library file with the app's own
// importer, so the catalogue is computed from the files and is checked against them. Not a test file.
import { decompressMxl } from '../../import/decompressMxl.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { SatbVoice } from '../../music/types.ts';
import { keyName } from '../../presentation/scoreViewModel.ts';

export interface FileFacts {
  composer: string | null;
  lyricist: string | null;
  arranger: string | null;
  translator: string | null;
  rights: string | null;
  key: string;
  keyChanges: boolean;
  parts: string;
  partCount: number;
  /** True only when the app's own identification gives exactly Soprano, Alto, Tenor and Bass, one part each (D-043). */
  satb: boolean;
}

function creator(doc: Document, type: string): string | null {
  const el = [...doc.getElementsByTagName('creator')].find((c) => c.getAttribute('type') === type);
  const text = el?.textContent?.replace(/\s+/g, ' ').trim();
  return text === undefined || text === '' ? null : text;
}

/** "Gesang, Pianoforte x4": the parts the importer made, names tidied, repeated names counted. */
function partsSummary(names: string[]): string {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim() || 'Unnamed part';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${name} x${n}` : name)).join(', ');
}

/** Four parts, identified as S, A, T and B once each by the importer. A split voice or an unnamed part never counts. */
export function isSatb(voices: readonly (SatbVoice | null)[]): boolean {
  const wanted: SatbVoice[] = [SatbVoice.Soprano, SatbVoice.Alto, SatbVoice.Tenor, SatbVoice.Bass];
  return voices.length === 4 && wanted.every((v) => voices.filter((x) => x === v).length === 1);
}

export async function readFileFacts(bytes: Uint8Array, fileName: string): Promise<FileFacts> {
  const copy = new Uint8Array(bytes).buffer as ArrayBuffer;
  const xml = fileName.toLowerCase().endsWith('.mxl') ? await decompressMxl(copy) : new TextDecoder().decode(copy);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const rights = doc.getElementsByTagName('rights')[0]?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

  const imported = await runImportPipeline(new File([copy], fileName));
  if (!imported.ok) throw new Error(`${fileName} does not import: ${imported.error.code}`);
  const first = imported.value.parts[0];
  const firstKey = first.measures[0].activeKey;
  const keyChanges = first.measures.some(
    (m) => m.activeKey.fifths !== firstKey.fifths || m.activeKey.mode !== firstKey.mode,
  );
  return {
    composer: creator(doc, 'composer'),
    lyricist: creator(doc, 'lyricist'),
    arranger: creator(doc, 'arranger'),
    translator: creator(doc, 'translator'),
    rights,
    key: keyName(firstKey),
    keyChanges,
    parts: partsSummary(imported.value.parts.map((p) => p.name)),
    partCount: imported.value.parts.length,
    satb: isSatb(imported.value.parts.map((p) => p.voice)),
  };
}
