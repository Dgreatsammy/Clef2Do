// @vitest-environment happy-dom
// D5: messages for meters and note types that are not supported name the thing, never "(null)".
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { measureXml, noteXml, singlePart } from './musicXmlBuilders.ts';
import { caught } from './testHelpers.ts';

const timeXml = (inner: string): string => `<attributes><divisions>4</divisions><time>${inner}</time></attributes>`;
const messageOf = (measure: string): { code: string; message: string } =>
  caught(() => buildScore(parseMusicXml(singlePart(measure)))) as { code: string; message: string };

describe('D5: time signature messages', () => {
  // D5: 3+2/8 and 3/4 + 2/8 are read now (additiveMeter.test.ts). The ones that stay unsupported keep the PR #30 wording and say why.
  it('names an additive meter that cannot be read', () => {
    const e = messageOf(measureXml('1', timeXml('<beats>3+x</beats><beat-type>8</beat-type>') + noteXml()));
    expect(e.code).toBe('TIME_SIG_INVALID');
    expect(e.message).toContain('Additive time signature 3+x/8 is not supported yet');
    expect(e.message).toContain('every group must be a whole number of at least 1');
    expect(e.message).toContain('part P1 (Soprano), measure 1');
    expect(e.message).not.toContain('null');
  });

  it('names a meter written as several beats / beat-type pairs that cannot be read', () => {
    const e = messageOf(measureXml('1', timeXml('<beats>3</beats><beat-type>4</beat-type><beats>2</beats><beat-type>7</beat-type>') + noteXml()));
    expect(e.code).toBe('TIME_SIG_INVALID');
    expect(e.message).toContain('Mixed time signature 3/4 + 2/7 is not supported yet');
    expect(e.message).toContain('the beat type must be 1, 2, 4, 8, 16 or 32');
  });

  it('says "missing" rather than null for an absent or non-numeric value', () => {
    for (const inner of ['<beats>x</beats><beat-type>4</beat-type>', '<beats>4</beats>', '<beats>4</beats><beat-type>y</beat-type>']) {
      const e = messageOf(measureXml('1', timeXml(inner) + noteXml()));
      expect(e.code).toBe('TIME_SIG_INVALID');
      expect(e.message).toContain('missing or is not a whole number');
      expect(e.message).not.toContain('null');
    }
  });

  it('names an unsupported 64th beat type and a 33-beat meter, both still rejected', () => {
    const a = messageOf(measureXml('1', timeXml('<beats>4</beats><beat-type>64</beat-type>') + noteXml()));
    expect(a.message).toContain('(64) is not supported');
    const b = messageOf(measureXml('1', timeXml('<beats>33</beats><beat-type>4</beat-type>') + noteXml()));
    expect(b.message).toContain('(33) is not supported');
  });

  it('reports the note types breve and 64th clearly', () => {
    const attrs = timeXml('<beats>4</beats><beat-type>4</beat-type>');
    for (const type of ['breve', '64th', '128th']) {
      const e = messageOf(measureXml('1', attrs + noteXml('', 'C', 4, type) + noteXml() + noteXml() + noteXml()));
      expect(e.code).toBe('DURATION_UNKNOWN_TYPE');
      expect(e.message).toContain(`The note type "${type}" in part P1 (Soprano), measure 1 is not supported yet`);
    }
  });
});
