// Stage 1: file reading and validation (task 3.1; Req 1). No content leaves the device.
import { ImportError } from './errors.ts';

export type SupportedExtension = 'mxl' | 'musicxml' | 'xml';

export type FileContent =
  | { kind: 'binary'; data: ArrayBuffer; extension: 'mxl' }
  | { kind: 'text'; data: string; extension: 'musicxml' | 'xml' };

/** Maximum accepted file size in bytes (20 MB, Req 1.7) */
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** A PDF is recognised by its extension or its MIME type. Its content is never read (D-041). */
function isPdf(ext: string, file: File): boolean {
  return ext === 'pdf' || file.type === 'application/pdf';
}

export async function readFile(file: File): Promise<FileContent> {
  const ext = extensionOf(file.name);
  if (ext !== 'mxl' && ext !== 'musicxml' && ext !== 'xml') {
    if (isPdf(ext, file)) {
      throw new ImportError(
        'FILE_PDF_NOT_SUPPORTED',
        'Solfa Studio cannot read PDF sheet music. It reads MusicXML files, so the PDF needs to be converted first.',
      );
    }
    const shown = ext === '' ? 'no extension' : `".${ext.slice(0, 20)}"`;
    throw new ImportError(
      'FILE_UNSUPPORTED_EXTENSION',
      `This file type is not supported (${shown}). Please choose a .mxl, .musicxml or .xml file.`,
    );
  }
  if (file.size === 0) {
    throw new ImportError('FILE_EMPTY', 'The file is empty. Please choose a file that contains a score.');
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new ImportError('FILE_TOO_LARGE', 'The file is larger than the 20 MB limit. Please choose a smaller file.');
  }
  if (ext === 'mxl') {
    return { kind: 'binary', data: await file.arrayBuffer(), extension: 'mxl' };
  }
  return { kind: 'text', data: await file.text(), extension: ext };
}
