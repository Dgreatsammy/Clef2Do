// @vitest-environment happy-dom
// Synthetic tests, with no score files, for behaviours first found on real hymn files (realHymns.test.ts runs
// those files only when SOLFA_REAL_HYMNS_DIR is set). The hidden empty part, the pickup with a restated time,
// verse 0 and the chord note without <voice> are covered in hiddenEmptyPart, unmarkedPickup*, pickupSections
// and lyricVerseIds tests; this file covers the rest: the <senza-misura/> reading (D-090), a shared-staff label
// drawn once (D-085), and the duplicate verse 0 message.
import { describe, it, expect } from 'vitest';
import { runImportPipeline } from '../pipeline.ts';
import { groupStaves } from '../../staff/layoutScore.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';

const run = (xml: string) => runImportPipeline(new File([xml], 'x.musicxml'));

const lyric = (number: string, text: string): string =>
  `<lyric number="${number}"><syllabic>single</syllabic><text>${text}</text></lyric>`;

describe('<senza-misura/> (no fixed metre)', () => {
  it('D-090, was a rejection (TIME_SIG_INVALID): is read as written, with no time signature stated and a 4/4 beat grid', async () => {
    const attrs = '<attributes><divisions>4</divisions><time><senza-misura/></time></attributes>';
    const xml = scoreXml({
      list: scorePartXml('P2', 'S. A.'),
      parts: partXml('P2', measureXml('1', attrs + noteXml() + noteXml() + noteXml() + noteXml())),
    });
    const r = await run(xml);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.value.parts[0]?.measures[0];
    expect(m).toMatchObject({ senzaMisura: true, timeStated: false, timeSignature: { beats: 4, beatType: 4 } });
    expect(m?.irregular).toBeUndefined();
  });
});

describe('a staff label shared by several voices (D-085)', () => {
  /** One part named "Music" with two voices on one staff. */
  const twoVoices = (name: string): string => {
    const v = (voice: string, step: string): string => noteXml(`<voice>${voice}</voice>`, step, 16, 'whole');
    const body = `${v('1', 'E')}<backup><duration>16</duration></backup>${v('2', 'C')}`;
    return scoreXml({ list: scorePartXml('P1', name, 'Mus.'), parts: partXml('P1', measureXml('1', ATTRS + body)) });
  };

  it('is drawn once, not "Mus./Mus."', async () => {
    const r = await run(twoVoices('Music'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.parts).toHaveLength(2);
    const staves = groupStaves(r.value);
    expect(staves).toHaveLength(1);
    expect(staves[0]?.label).toBe('Mus.');
  });
});

describe('two lyrics both numbered verse 0 on one note', () => {
  it('are rejected, naming the part, the measure and verse 0, and saying nothing was merged', async () => {
    const body = noteXml(lyric('part1verse0', 'No') + lyric('part1verse0', 'He')) + noteXml() + noteXml() + noteXml();
    const r = await run(scoreXml({ list: scorePartXml('P1', 'SOPRANO'), parts: partXml('P1', measureXml('1', ATTRS + body)) }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('UNSUPPORTED_NOTATION');
    for (const piece of ['part P1 (SOPRANO), measure 1', 'two lyrics for verse 0', 'Nothing was merged']) expect(r.error.message).toContain(piece);
  });
});
