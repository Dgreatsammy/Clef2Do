// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { runImportPipeline, titleFromFileName } from '../pipeline.ts';
import { simpleMeasure, singlePart } from './musicXmlBuilders.ts';

function titleOf(head: string, fallbackTitle?: string): string | null {
  return parseMusicXml(singlePart(simpleMeasure(), head), fallbackTitle === undefined ? {} : { fallbackTitle }).title;
}

const work = (t: string): string => `<work><work-title>${t}</work-title></work>`;
const movement = (t: string): string => `<movement-title>${t}</movement-title>`;
const credit = (type: string | null, words: string, size?: string): string =>
  `<credit page="1">${type === null ? '' : `<credit-type>${type}</credit-type>`}<credit-words${size === undefined ? '' : ` font-size="${size}"`}>${words}</credit-words></credit>`;

describe('title recognition (D-074)', () => {
  it('keeps a lone work-title or movement-title', () => {
    expect(titleOf(work('Hymn'))).toBe('Hymn');
    expect(titleOf(movement('Das Wandern'))).toBe('Das Wandern');
  });

  it('joins a collection work-title with a different movement-title', () => {
    expect(titleOf(work('6 Lieder, Op.48') + movement('Bitten'))).toBe('6 Lieder, Op.48: Bitten');
  });

  it('uses the longer of two titles when one contains the other, and one when they are equal', () => {
    expect(titleOf(work('Requiem') + movement('REQUIEM K. 626'))).toBe('REQUIEM K. 626');
    expect(titleOf(work('Ode to Joy') + movement('ode to joy'))).toBe('ode to joy');
  });

  it('joins a short movement title unless it matches whole words of the work title', () => {
    expect(titleOf(work('Mass in B') + movement('I'))).toBe('Mass in B: I');
    expect(titleOf(work('Mass in B') + movement('A'))).toBe('Mass in B: A');
    expect(titleOf(work('Sonata') + movement('Sona'))).toBe('Sonata: Sona');
    expect(titleOf(work('Mass in B') + movement('Mass in B'))).toBe('Mass in B');
    expect(titleOf(work('Mass in B minor') + movement('Mass in B'))).toBe('Mass in B minor');
    expect(titleOf(work('Mass') + movement('Mass in B'))).toBe('Mass in B');
    expect(titleOf(work('Mass in B') + movement('in B'))).toBe('Mass in B');
  });

  it('reads the credit-type title when work and movement are empty', () => {
    expect(titleOf(work('') + credit('composer', 'J. Bach') + credit('title', 'Für   Elise'))).toBe('Für Elise');
  });

  it('reads the largest first-page credit when no credit has a credit-type', () => {
    const head = credit(null, 'Frederic Chopin', '12') + credit(null, 'Waltz in A Minor', '24') + credit(null, 'B 150', '14');
    expect(titleOf(head)).toBe('Waltz in A Minor');
  });

  it('does not take a small untyped credit such as a copyright line', () => {
    expect(titleOf(credit(null, 'Copyright ©', '10.0763'))).toBeNull();
    expect(titleOf(credit('composer', 'Somebody', '30'))).toBeNull();
  });

  it('skips placeholder titles in favour of a real one', () => {
    expect(titleOf(work('Title') + movement('Under the Moon'))).toBe('Under the Moon');
    expect(titleOf(work('Untitled score') + credit('title', 'Real Name'))).toBe('Real Name');
    expect(titleOf(work('Partitura sem título') + credit('title', 'Title'))).toBe('Partitura sem título');
  });

  it('falls back to the supplied file name, then to a placeholder, then to null', () => {
    expect(titleOf(work('Title'), 'test_clefs')).toBe('test_clefs');
    expect(titleOf(work('Title'))).toBe('Title');
    expect(titleOf('')).toBeNull();
    expect(titleOf('', 'my song')).toBe('my song');
  });

  it('removes only a MusicXML extension from a file name', () => {
    expect(titleFromFileName('Ave Maria.MXL')).toBe('Ave Maria');
    expect(titleFromFileName('a.b.musicxml')).toBe('a.b');
    expect(titleFromFileName('notes.txt')).toBe('notes.txt');
  });

  it('titles an untitled imported file with its file name', async () => {
    const file = new File([singlePart(simpleMeasure())], 'Hark the Herald.musicxml', { type: 'application/xml' });
    const result = await runImportPipeline(file);
    expect(result.ok && result.value.title).toBe('Hark the Herald');
  });
});
