// Static sample catalogue (task 5.2). No XML content: safe to import at startup.

export interface SampleCatalogueEntry {
  name: string;
  displayName: string;
}

export const SAMPLE_CATALOGUE: readonly SampleCatalogueEntry[] = [
  { name: 'alleluia', displayName: 'Alleluia (sample)' },
  { name: 'evening-song', displayName: 'Evening Song (sample)' },
];
