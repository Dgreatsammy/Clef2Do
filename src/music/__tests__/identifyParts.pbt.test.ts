// Feature: score-model-import, Property 4: Part identifier name-abbreviation equivalence
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { identifyParts } from '../satb/identifyParts.ts';
import { SatbVoice } from '../types.ts';

const TOKENS: [string, SatbVoice][] = [
  ['Soprano', SatbVoice.Soprano],
  ['S', SatbVoice.Soprano],
  ['Sop', SatbVoice.Soprano],
  ['Alto', SatbVoice.Alto],
  ['A', SatbVoice.Alto],
  ['Alt', SatbVoice.Alto],
  ['Tenor', SatbVoice.Tenor],
  ['T', SatbVoice.Tenor],
  ['Ten', SatbVoice.Tenor],
  ['Bass', SatbVoice.Bass],
  ['B', SatbVoice.Bass],
  ['Bas', SatbVoice.Bass],
];

describe('Property 4: Part identifier name-abbreviation equivalence', () => {
  for (const [token, voice] of TOKENS) {
    it(`"${token}" as partName and as partAbbreviation give the same voice under any casing`, () => {
      const casing = fc
        .array(fc.boolean(), { minLength: token.length, maxLength: token.length })
        .map((flags) => [...token].map((c, i) => (flags[i] === true ? c.toUpperCase() : c.toLowerCase())).join(''));
      fc.assert(
        fc.property(casing, (t) => {
          const byName = identifyParts([{ partName: t, partAbbreviation: '' }])[0];
          const byAbbr = identifyParts([{ partName: 'unmatched', partAbbreviation: t }])[0];
          expect(byName).toBe(byAbbr);
          expect(byName).toBe(voice);
        }),
        { numRuns: 100 },
      );
    });
  }
});
