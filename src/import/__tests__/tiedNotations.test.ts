// @vitest-environment happy-dom
// D1: a tie written only as <notations><tied> is read like a <tie>. Fixtures are self-authored.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parseMusicXml } from '../parseMusicXml.ts';
import { buildScore } from '../../music/buildScore.ts';
import { buildTimeline } from '../../audio/timeline.ts';
import { measureXml, noteXml, ATTRS, singlePart } from './musicXmlBuilders.ts';
import type { Score, NoteEvent } from '../../music/types.ts';

const dir = (import.meta as ImportMeta & { dirname: string }).dirname;
const fixture = (name: string): string => readFileSync(`${dir}/fixtures/${name}`, 'utf8');
const build = (xml: string): Score => buildScore(parseMusicXml(xml));
const notes = (s: Score): NoteEvent[] =>
  (s.parts[0]?.measures ?? []).flatMap((m) => m.beatCells.flatMap((c) => c.events)).filter((e): e is NoteEvent => e.kind === 'note');
const tied = (type: string): string => `<notations><tied type="${type}"/></notations>`;
const tie = (type: string): string => `<tie type="${type}"/>`;
const onsets = (s: Score): number => buildTimeline(s).parts[0]?.notes.length ?? 0;

describe('D1: <tied> without <tie>', () => {
  it('sustains across the barline, identically to a file that has both', () => {
    const only = build(fixture('tied-only.musicxml'));
    const both = build(fixture('tie-and-tied.musicxml'));
    expect(only).toEqual(both);
    expect(notes(only).filter((n) => n.tieStart || n.tieStop)).toHaveLength(2);
    expect(onsets(only)).toBe(7); // 8 notes, the second G sustains the first
    expect(onsets(both)).toBe(7);
  });

  it('does not make a tie of let-ring', () => {
    const s = build(singlePart(measureXml('1', ATTRS + noteXml(tied('let-ring')) + noteXml(tied('let-ring')) + noteXml() + noteXml())));
    expect(notes(s).some((n) => n.tieStart || n.tieStop)).toBe(false);
    expect(onsets(s)).toBe(4);
  });

  it('a stop with no matching start does not sustain anything', () => {
    const s = build(singlePart(measureXml('1', ATTRS + noteXml(tied('stop')) + noteXml() + noteXml() + noteXml())));
    expect(onsets(s)).toBe(4);
  });

  it('<tie> wins when both exist, so nothing is added from <tied>', () => {
    const s = build(singlePart(measureXml('1', ATTRS + noteXml(tie('start') + tied('stop')) + noteXml(tie('stop')) + noteXml() + noteXml())));
    const [a, b] = notes(s);
    expect([a?.tieStart, a?.tieStop, b?.tieStart, b?.tieStop]).toEqual([true, false, false, true]);
  });

  it('reads "continue" as a stop and a start (a three-note tie)', () => {
    const s = build(singlePart(measureXml('1', ATTRS + noteXml(tied('start')) + noteXml(tied('continue')) + noteXml(tied('stop')) + noteXml())));
    expect(onsets(s)).toBe(2);
  });
});
