// Sample score XML (task 5.2). Loaded ONLY through the dynamic import() in pipeline.ts,
// so the XML stays out of the initial bundle (Req 2.9, 15.7).
import alleluiaMusicXml from './alleluia.musicxml?raw';
import eveningSongMusicXml from './evening-song.musicxml?raw';

export const SAMPLE_SCORES: Readonly<Record<string, string>> = {
  'alleluia': alleluiaMusicXml,
  'evening-song': eveningSongMusicXml,
};
