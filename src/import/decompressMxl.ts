// Stage 2: MXL decompression (task 3.2; Req 3). Hand-written ZIP directory reader plus the
// native DecompressionStream('deflate-raw'). Archives are untrusted input (C10).
import { ImportError } from './errors.ts';

/** Maximum total uncompressed output (50 MB, Req 3.10), counted on bytes actually produced. */
const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const EOCD_SIZE = 22;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const MAX_COMMENT = 0xffff;

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function invalid(message: string): ImportError {
  return new ImportError('MXL_INVALID_ZIP', message);
}

function zip64(): ImportError {
  return invalid('This archive uses the ZIP64 format, which is not supported. Please re-export the score.');
}

function notZip(): ImportError {
  return invalid('The file is corrupt or is not a valid .mxl file (no ZIP directory was found).');
}

function readEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = bytes.byteLength;
  if (length < EOCD_SIZE) throw notZip();

  // Search backwards for the end-of-central-directory signature.
  let eocd = -1;
  const lowest = Math.max(0, length - EOCD_SIZE - MAX_COMMENT);
  for (let p = length - EOCD_SIZE; p >= lowest; p--) {
    if (view.getUint32(p, true) === SIG_EOCD) {
      eocd = p;
      break;
    }
  }
  if (eocd < 0) throw notZip();

  if (eocd >= 20 && view.getUint32(eocd - 20, true) === SIG_ZIP64_LOCATOR) throw zip64();
  const diskNumber = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const countOnDisk = view.getUint16(eocd + 8, true);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const commentLength = view.getUint16(eocd + 20, true);

  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw zip64();
  if (eocd + EOCD_SIZE + commentLength > length) {
    throw invalid('The ZIP end record is truncated: its comment length runs past the end of the file.');
  }
  if (diskNumber !== 0 || cdDisk !== 0 || countOnDisk !== count) {
    throw invalid('Multi-part ZIP archives are not supported.');
  }
  if (cdOffset + cdSize + 4 <= length && view.getUint32(cdOffset + cdSize, true) === SIG_ZIP64_EOCD) throw zip64();
  if (count === 0) throw invalid('The archive contains no files.');
  if (cdOffset > length || cdSize > length - cdOffset) {
    throw invalid('The ZIP directory offset or size points outside the file. The file may be truncated.');
  }
  if (count * CENTRAL_HEADER_SIZE > cdSize) {
    throw invalid('The ZIP entry count is larger than the directory can hold. The file may be corrupt.');
  }

  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder('utf-8');
  const cdEnd = cdOffset + cdSize;
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + CENTRAL_HEADER_SIZE > cdEnd || view.getUint32(p, true) !== SIG_CENTRAL) {
      throw invalid('A ZIP directory entry is damaged or missing. The file may be corrupt.');
    }
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const uncompressedSize = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw zip64();
    }
    const next = p + CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLen;
    if (next > cdEnd) {
      throw invalid('A ZIP entry name or extra-field length runs past the directory. The file may be corrupt.');
    }
    if (localOffset > length - LOCAL_HEADER_SIZE) {
      throw invalid('A ZIP entry points to a file header outside the archive. The file may be truncated.');
    }
    if ((flags & 1) !== 0) {
      throw invalid('The archive contains an encrypted file, which is not supported.');
    }
    if (method !== 0 && method !== 8) {
      throw invalid(`The archive uses unsupported compression (method ${method}). Only stored and deflate are supported.`);
    }
    const nameStart = p + CENTRAL_HEADER_SIZE;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    p = next;
  }
  return entries;
}

function normalisePath(path: string): string {
  let out = path.trim();
  while (out.startsWith('./')) out = out.slice(2);
  while (out.startsWith('/')) out = out.slice(1);
  return out;
}

function findEntry(entries: ZipEntry[], path: string): ZipEntry | undefined {
  const wanted = normalisePath(path);
  return entries.find((e) => normalisePath(e.name) === wanted);
}

function tooBig(): ImportError {
  return invalid('The archive expands beyond the 50 MB size limit and was not opened.');
}

function corrupt(): ImportError {
  return invalid('The compressed data in the archive is corrupt or truncated.');
}

/** Extracts one entry. `budget.used` accumulates output bytes across the whole archive. */
async function extract(bytes: Uint8Array, entry: ZipEntry, budget: { used: number }): Promise<Uint8Array> {
  const length = bytes.byteLength;
  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  const h = entry.localOffset;
  if (view.getUint32(h, true) !== SIG_LOCAL) {
    throw invalid('A ZIP file header is damaged. The file may be corrupt.');
  }
  const nameLength = view.getUint16(h + 26, true);
  const extraLength = view.getUint16(h + 28, true);
  const dataStart = h + LOCAL_HEADER_SIZE + nameLength + extraLength;
  if (dataStart > length || entry.compressedSize > length - dataStart) {
    throw invalid('A ZIP entry runs past the end of the file. The file may be truncated.');
  }
  const compressed = bytes.slice(dataStart, dataStart + entry.compressedSize);

  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) throw corrupt();
    budget.used += entry.compressedSize;
    if (budget.used > MAX_OUTPUT_BYTES) throw tooBig();
    return compressed;
  }

  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  // Feed concurrently with reading to avoid back-pressure deadlock. Write errors are
  // surfaced through the read side, so they are swallowed here.
  const feed = writer.write(compressed).then(() => writer.close());
  feed.catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let produced = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      produced += value.byteLength;
      budget.used += value.byteLength;
      if (budget.used > MAX_OUTPUT_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw tooBig();
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw corrupt();
  }
  if (produced !== entry.uncompressedSize) throw corrupt();
  const out = new Uint8Array(produced);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Labels used to resolve the declared encoding of a document without a byte-order mark. */
function declaredEncoding(bytes: Uint8Array): string | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const m = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([^"']+)["']/.exec(head);
  return m?.[1] ?? null;
}

/** Decodes document bytes to a string, honouring BOMs and the XML declaration (Req 3.8). */
function decodeDocument(bytes: Uint8Array, what: string): string {
  let label: string;
  let start = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    label = 'utf-8';
    start = 3;
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    label = 'utf-16le';
    start = 2;
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    label = 'utf-16be';
    start = 2;
  } else {
    label = declaredEncoding(bytes) ?? 'utf-8';
  }
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(label, { fatal: true });
  } catch {
    throw new ImportError(
      'XML_MALFORMED',
      `The ${what} declares an unknown text encoding ("${label.slice(0, 30)}"), so it cannot be read.`,
    );
  }
  let text: string;
  try {
    text = decoder.decode(bytes.subarray(start));
  } catch {
    throw new ImportError('XML_MALFORMED', `The ${what} contains text that is not valid in its declared encoding.`);
  }
  const normalised = decoder.encoding === 'utf-8' ? text : text.replace(
    /^(\s*<\?xml[^>]*?\sencoding\s*=\s*)(["'])[^"']*\2/,
    '$1$2UTF-8$2',
  );
  return normalised;
}

/**
 * Returns the root MusicXML document as a UTF-8 string.
 * Throws ImportError: MXL_INVALID_ZIP, MXL_MISSING_CONTAINER, MXL_NO_ROOTFILE,
 * MXL_ROOTFILE_NOT_FOUND, or XML_MALFORMED for an undecodable document encoding.
 */
export async function decompressMxl(data: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(data);
  const entries = readEntries(bytes);
  const budget = { used: 0 };

  const containerEntry = findEntry(entries, 'META-INF/container.xml');
  if (containerEntry === undefined) {
    throw new ImportError('MXL_MISSING_CONTAINER', 'The archive has no META-INF/container.xml, so the score cannot be located.');
  }
  const containerText = decodeDocument(await extract(bytes, containerEntry, budget), 'container.xml');
  const containerDoc = new DOMParser().parseFromString(containerText, 'text/xml');
  const containerRoot = containerDoc.documentElement as Element | null;
  if (
    containerRoot === null ||
    containerRoot.localName === 'parsererror' ||
    containerDoc.getElementsByTagNameNS('*', 'parsererror').length > 0
  ) {
    throw new ImportError('MXL_NO_ROOTFILE', 'META-INF/container.xml is not valid XML, so the score cannot be located.');
  }
  const rootfile = containerDoc.getElementsByTagNameNS('*', 'rootfile')[0] as Element | undefined;
  const fullPath = rootfile?.getAttribute('full-path')?.trim() ?? '';
  if (fullPath === '') {
    throw new ImportError('MXL_NO_ROOTFILE', 'META-INF/container.xml does not name a root score file.');
  }
  const rootEntry = findEntry(entries, fullPath);
  if (rootEntry === undefined) {
    throw new ImportError('MXL_ROOTFILE_NOT_FOUND', `The score file "${fullPath.slice(0, 80)}" named in the archive was not found.`);
  }
  return decodeDocument(await extract(bytes, rootEntry, budget), 'score file');
}
