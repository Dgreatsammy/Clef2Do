// @vitest-environment happy-dom
// D4 keeps a file that imported before D4 importing the same way: a choir with an identifiable S/A/T/B set plus a keyboard
// part that is readable only through the cross-staff reading is imported as its four choir parts, with the partsSelected
// notice (the reading before D4 refused the whole file and fell back to the choir). A file with no choir set keeps its
// cross-staff part, which is newly accepted.
import { describe, it, expect } from 'vitest';
import { runImportPipeline } from '../pipeline.ts';
import { solfaForScore } from '../../music/solfa/convert.ts';
import { buildScoreView } from '../../presentation/scoreViewModel.ts';
import { DEFAULT_CONVENTIONS } from '../../presentation/conventions.ts';
import { ATTRS, measureXml, noteXml, partXml, scorePartXml, scoreXml } from './musicXmlBuilders.ts';
import type { Score } from '../../music/types.ts';

const choirBar = (): string => measureXml('1', ATTRS + noteXml() + noteXml() + noteXml() + noteXml());
const staffNote = (staff: number, step: string, octave: number): string =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>${staff}</staff></note>`;
/** One voice that crosses from staff 1 to staff 2 in the middle of the bar. */
const keyboard = (id: string): string =>
  partXml(id, measureXml('1', ATTRS + '<attributes><staves>2</staves></attributes>' + staffNote(1, 'C', 5) + staffNote(1, 'D', 5) + staffNote(2, 'E', 3) + staffNote(2, 'F', 3)));
const run = async (xml: string): Promise<Score> => {
  const r = await runImportPipeline(new File([xml], 'f.musicxml'));
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe('a choir set plus a part that crosses staves', () => {
  const names = ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano'];
  const xml = scoreXml({
    list: names.map((n, i) => scorePartXml(`P${i}`, n)).join(''),
    parts: [0, 1, 2, 3].map((i) => partXml(`P${i}`, choirBar())).join('') + keyboard('P4'),
  });

  it('imports the four choir parts only and shows the partsSelected notice, as before D4', async () => {
    const score = await run(xml);
    expect(score.parts.map((p) => p.voice)).toEqual(['Soprano', 'Alto', 'Tenor', 'Bass']);
    expect(score.omittedParts).toEqual(['Piano']);
    const view = buildScoreView(score, solfaForScore(score), DEFAULT_CONVENTIONS);
    expect(view.notices.find((n) => n.kind === 'partsSelected')?.text).toContain('Piano');
  });

  it('still reads a keyboard part that does not cross staves whole, as before', async () => {
    const plain = xml.replace(/<part id="P4">[\s\S]*<\/part>/, partXml('P4', choirBar()));
    expect((await run(plain)).parts).toHaveLength(5);
  });
});

describe('a file with no choir set', () => {
  it('keeps its cross-staff keyboard part (newly accepted)', async () => {
    const xml = scoreXml({
      list: scorePartXml('P0', 'Voice') + scorePartXml('P1', 'Piano'),
      parts: partXml('P0', choirBar()) + keyboard('P1'),
    });
    const score = await run(xml);
    expect(score.parts).toHaveLength(2);
    expect(score.omittedParts ?? []).toEqual([]);
    const events = score.parts[1]?.measures[0]?.beatCells.flatMap((c) => c.events) ?? [];
    expect(events.filter((e) => e.kind === 'note' && e.writtenStaff === 2)).toHaveLength(2);
  });

  it('keeps it beside four choir parts when that is the whole file (four parts is not a selection)', async () => {
    const xml = scoreXml({
      list: ['Soprano', 'Alto', 'Tenor', 'Piano'].map((n, i) => scorePartXml(`P${i}`, n)).join(''),
      parts: [0, 1, 2].map((i) => partXml(`P${i}`, choirBar())).join('') + keyboard('P3'),
    });
    expect((await run(xml)).parts).toHaveLength(4);
  });
});
