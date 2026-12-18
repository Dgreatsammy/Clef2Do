import { describe, expect, it } from 'vitest';
import { parseRoute, ROUTES, routeFor } from '../routes.ts';
import { parseAnyPracticeLink } from '../../share/practiceLink.ts';

describe('route table (D-106)', () => {
  it('has the five pages, in navigation order, with their hashes', () => {
    expect(ROUTES.map((r) => [r.label, r.hash])).toEqual([
      ['Home', '#/'],
      ['Practise', '#/practise'],
      ['Find a Score', '#/find'],
      ['Hymns', '#/hymns'],
      ['Help', '#/help'],
    ]);
  });

  it('gives each page its own title, all ending in Clef2Do', () => {
    const titles = ROUTES.map((r) => r.title);
    expect(new Set(titles).size).toBe(5);
    for (const t of titles) expect(t).toContain('Clef2Do');
    expect(routeFor('find').title).toBe('Find a Score – Clef2Do');
  });

  it('parses every route hash back to its page', () => {
    for (const r of ROUTES) expect(parseRoute(r.hash)).toBe(r.page);
  });
});

describe('parseRoute', () => {
  it('treats an empty or bare hash as Home', () => {
    for (const h of ['', '#', '#/', '/']) expect(parseRoute(h)).toBe('home');
  });

  it('ignores case, a trailing slash and a query after the route', () => {
    expect(parseRoute('#/Practise/')).toBe('practise');
    expect(parseRoute('#/find?q=amazing')).toBe('find');
    expect(parseRoute('#/HELP')).toBe('help');
  });

  it('sends unknown hashes to Home', () => {
    for (const h of ['#/nope', '#/practise/extra', '#foo', '#main', '#/home', '#//find', '#practise']) {
      expect(parseRoute(h), h).toBe('home');
    }
  });

  it('opens Practise for the existing practice links, which have no slash (D-039, D-101)', () => {
    for (const h of [
      '#sample=alleluia&shift=2&part=Alto',
      '#sample=alleluia',
      '#library=lift-every-voice-and-sing&shift=0&part=Tenor',
      '#library=lift-every-voice-and-sing',
      'sample=alleluia',
    ]) {
      expect(parseRoute(h), h).toBe('practise');
    }
  });

  it('still opens Practise for a practice link with a bad value, where its notice is shown', () => {
    expect(parseRoute('#library=no-such-score&part=Alto')).toBe('practise');
    expect(parseRoute('#sample=')).toBe('practise');
  });

  it('agrees with the practice-link parser on what a valid link is', () => {
    const ctx = { samples: ['alleluia'], partNames: ['Soprano', 'Alto', 'Tenor', 'Bass'] };
    for (const h of ['#sample=alleluia&part=Alto', '#library=lift-every-voice-and-sing&part=Tenor']) {
      expect(parseAnyPracticeLink(h, ctx)).not.toBeNull();
      expect(parseRoute(h)).toBe('practise');
    }
  });

  it('lets a slash route win over a practice-link key', () => {
    expect(parseRoute('#/find?sample=alleluia')).toBe('find');
    expect(parseRoute('#/help&library=x')).toBe('home');
  });

  it('does not treat a key that only contains "sample" or "library" as a practice link', () => {
    expect(parseRoute('#samples=1')).toBe('home');
    expect(parseRoute('#mylibrary=1')).toBe('home');
  });

  it('copes with a very long hash without throwing', () => {
    expect(parseRoute(`#${'a'.repeat(5000)}`)).toBe('home');
    expect(parseRoute(`#sample=${'a'.repeat(5000)}`)).toBe('home');
  });
});
