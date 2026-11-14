import { ImportError } from './errors.ts';
import type { RawScore } from './types.ts';

export function parseMusicXml(_xml: string): RawScore {
  throw new ImportError('PARSER_NOT_IMPLEMENTED', 'The MusicXML parser has not been implemented yet.');
}
