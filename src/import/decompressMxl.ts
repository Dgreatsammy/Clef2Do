// Stage 2: MXL decompression (task 3.2; Req 3). Hand-written ZIP directory reader plus the
// native DecompressionStream('deflate-raw'). Archives are untrusted input (C10).
import { CRC32_INIT, crc32Finish, crc32Update } from './crc32.ts';
import { ImportError } from './errors.ts';
import { findDescendant, hasParserError } from './xmlDom.ts';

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
  /** CRC-32 from the central directory, which is authoritative also when a data descriptor follows the data */
  crc: number;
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
    const crc = view.getUint32(p + 16, true);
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
    entries.push({ name, method, compressedSize, uncompressedSize, crc, localOffset });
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

function checksumMismatch(): ImportError {
  return invalid('The file looks damaged (checksum mismatch). Please export or download the score again.');
}

function corrupt(): ImportError {
  return invalid('The compressed data in the archive is corrupt or truncated.');
}

/** Size of each slice fed to the decompressor, so an oversized archive can be aborted promptly. */
const FEED_SLICE = 64 * 1024;

function noDecompression(): ImportError {
  return invalid(
    'Your browser cannot open .mxl files because it lacks built-in decompression. Use a current browser, or export an uncompressed .musicxml file.',
  );
}

/** The bytes of one unpacked entry, as the pieces the decompressor produced (never joined into one buffer). */
interface Unpacked {
  chunks: Uint8Array[];
}

/**
 * Extracts one entry. `budget.used` accumulates output bytes across the whole archive. The output stays in the chunks the
 * decompressor produced, and its CRC-32 is checked as they arrive, so a large document is held once, not copied into a
 * second buffer for the check and again for the text.
 */
async function extract(bytes: Uint8Array, entry: ZipEntry, budget: { used: number }): Promise<Unpacked> {
  const length = bytes.byteLength;
  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  // Cheap early rejection on the declared size. The produced byte count stays authoritative.
  if (entry.uncompressedSize > MAX_OUTPUT_BYTES - budget.used) throw tooBig();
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
  const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) throw corrupt();
    budget.used += entry.compressedSize;
    if (budget.used > MAX_OUTPUT_BYTES) throw tooBig();
    if (crc32Finish(crc32Update(CRC32_INIT, compressed)) !== entry.crc) throw checksumMismatch();
    return { chunks: [compressed] };
  }

  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch {
    throw noDecompression();
  }
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  // Feed in slices, concurrently with reading (avoids back-pressure deadlock). Any write
  // failure also errors the read side, which reports it, so the rejection is swallowed here.
  const feed = (async (): Promise<void> => {
    for (let o = 0; o < compressed.byteLength; o += FEED_SLICE) {
      await writer.ready;
      await writer.write(compressed.slice(o, Math.min(o + FEED_SLICE, compressed.byteLength)));
    }
    await writer.close();
  })().catch(() => undefined);

  const chunks: Uint8Array[] = [];
  let crc = CRC32_INIT;
  let produced = 0;
  let overflow = false;
  let failed = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      produced += value.byteLength;
      budget.used += value.byteLength;
      if (budget.used > MAX_OUTPUT_BYTES) {
        overflow = true;
        break;
      }
      crc = crc32Update(crc, value);
      chunks.push(value);
    }
  } catch {
    failed = true;
  }
  if (overflow) {
    await reader.cancel().catch(() => undefined);
    await writer.abort().catch(() => undefined);
  }
  await feed;
  if (overflow) throw tooBig();
  if (failed || produced !== entry.uncompressedSize) throw corrupt();
  if (crc32Finish(crc) !== entry.crc) throw checksumMismatch();
  return { chunks };
}

/** Labels used to resolve the declared encoding of a document without a byte-order mark. */
function declaredEncoding(bytes: Uint8Array): string | null {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const m = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([^"']+)["']/.exec(head);
  return m?.[1] ?? null;
}

/** The text of a decoded document and, for a lenient read, a warning about an encoding that was not honoured. */
export interface DecodedDocument {
  text: string;
  warning?: string;
}

/** Advice added to every encoding warning: the fix is in the notation program, not in Clef2Do. */
const SAVE_AS_UTF8 = 'If they do, save the score as UTF-8 from your notation program and import it again.';

const HEAD_BYTES = 512;

/** Encodings (as TextDecoder names them) that give one character per byte. */
const SINGLE_BYTE = /^(windows-125\d|iso-8859-\d+|ibm866|koi8-[ru]|macintosh|x-mac-cyrillic)$/;

/** True when the bytes are valid UTF-8 and at least one character takes more than one byte (so they are not plain ASCII). */
function hasMultibyteUtf8(chunks: Uint8Array[]): boolean {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let high = false;
  try {
    chunks.forEach((chunk, i) => {
      if (!high) high = chunk.some((b) => b >= 0x80);
      decoder.decode(chunk, { stream: i < chunks.length - 1 });
    });
  } catch {
    return false;
  }
  return high;
}

/** A copy of the first bytes of the chunks, enough to see a byte-order mark and the XML declaration. */
function headOf(chunks: Uint8Array[]): Uint8Array {
  const head = new Uint8Array(HEAD_BYTES);
  let n = 0;
  for (const c of chunks) {
    if (n >= HEAD_BYTES) break;
    const take = Math.min(c.byteLength, HEAD_BYTES - n);
    head.set(c.subarray(0, take), n);
    n += take;
  }
  return head.subarray(0, n);
}

/**
 * Decodes a document held as chunks to a string, honouring BOMs and the XML declaration (Req 3.8). The chunks are decoded as
 * they are (no joined copy of the bytes); `release` drops each one once it has been read, for a large document the
 * caller no longer needs. Strict (the .mxl route): an unknown label or bytes invalid in the declared encoding throw
 * XML_MALFORMED. Lenient (a plain .xml file, D3): an unknown label falls back to UTF-8 with a warning, and invalid
 * bytes become U+FFFD, also with a warning, because accented letters may then look wrong. A correctly decoded file has none.
 */
export function decodeXmlChunks(chunks: Uint8Array[], what: string, lenient: boolean, release = false): DecodedDocument {
  const head = headOf(chunks);
  let label: string;
  let skip = 0;
  let rewriteDeclaration = false;
  let warning: string | undefined;
  let declared = false;
  if (head.length >= 3 && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) {
    label = 'utf-8';
    skip = 3;
  } else if (head.length >= 2 && head[0] === 0xff && head[1] === 0xfe) {
    label = 'utf-16le';
    skip = 2;
  } else if (head.length >= 2 && head[0] === 0xfe && head[1] === 0xff) {
    label = 'utf-16be';
    skip = 2;
  } else {
    const named = declaredEncoding(head);
    declared = named !== null;
    label = named ?? 'utf-8';
    // Without a BOM a document cannot be UTF-16 if its declaration was readable as ASCII,
    // so the declaration is wrong: read the bytes as UTF-8 and correct the declaration.
    if (/^utf-?16(le|be)?$/i.test(label)) {
      label = 'utf-8';
      rewriteDeclaration = true;
    }
  }
  let known = true;
  try {
    new TextDecoder(label);
  } catch {
    known = false;
    if (!lenient) {
      throw new ImportError(
        'XML_MALFORMED',
        `The ${what} declares an unknown text encoding ("${label.slice(0, 30)}"), so it cannot be read.`,
      );
    }
    warning = `This file declares a text encoding that this browser cannot read ("${label.slice(0, 30)}"). It was read as UTF-8, so some accented letters may look wrong. ${SAVE_AS_UTF8}`;
    rewriteDeclaration = true;
  }
  let readLabel = known ? label : 'utf-8';
  // A lenient read of a file that declares a single-byte encoding but whose bytes are valid UTF-8 with accented letters
  // was written as UTF-8 with a wrong declaration (a plain .xml was always read as UTF-8 before D3): read it as UTF-8.
  if (known && lenient && skip === 0 && SINGLE_BYTE.test(new TextDecoder(label).encoding) && hasMultibyteUtf8(chunks)) {
    warning = `This file declares the text encoding "${label.slice(0, 30)}", but its text is valid UTF-8 with accented letters, so it was read as UTF-8. If letters look wrong, save the score as UTF-8 from your notation program and import it again.`;
    readLabel = 'utf-8';
    rewriteDeclaration = true;
  }

  const decodeAll = (fatal: boolean, consume: boolean): { pieces: string[]; encoding: string } => {
    const decoder = new TextDecoder(readLabel, { fatal });
    const pieces: string[] = [];
    let toSkip = skip;
    chunks.forEach((chunk, i) => {
      let c = chunk;
      if (toSkip > 0) {
        const cut = Math.min(toSkip, c.byteLength);
        c = c.subarray(cut);
        toSkip -= cut;
      }
      pieces.push(decoder.decode(c, { stream: i < chunks.length - 1 }));
      if (consume) chunks[i] = new Uint8Array(0);
    });
    if (chunks.length === 0) pieces.push(decoder.decode());
    return { pieces, encoding: decoder.encoding };
  };

  let decoded: { pieces: string[]; encoding: string };
  try {
    // A strict read, or the first try of a lenient one: invalid bytes throw. Only a strict read may drop the chunks as it goes.
    decoded = decodeAll(true, release && !lenient);
  } catch {
    if (!lenient) throw new ImportError('XML_MALFORMED', `The ${what} contains text that is not valid in its declared encoding.`);
    // A lenient read keeps going with U+FFFD for the bytes that are not valid, and says so.
    decoded = decodeAll(false, false);
    const where = declared ? `its declared text encoding ("${readLabel.slice(0, 30)}")` : readLabel.toUpperCase();
    warning ??= `Some characters in this file are not valid in ${where}, so they were replaced and some accented letters may look wrong. ${SAVE_AS_UTF8}`;
  }
  const pieces = decoded.pieces;
  // The declaration is in the first pieces; join them until it cannot be cut in two.
  while (pieces.length > 1 && (pieces[0] as string).length < HEAD_BYTES) pieces.splice(0, 2, (pieces[0] as string) + (pieces[1] as string));
  if (pieces.length > 0 && (decoded.encoding !== 'utf-8' || rewriteDeclaration)) {
    pieces[0] = (pieces[0] as string).replace(/^(\s*<\?xml[^>]*?\sencoding\s*=\s*)(["'])[^"']*\2/, '$1$2UTF-8$2');
  }
  const text = pieces.length === 1 ? (pieces[0] as string) : pieces.join('');
  return warning === undefined ? { text } : { text, warning };
}

/** The same for a document held in one buffer (a plain .xml or .musicxml file, D3). */
export function decodeXmlBytes(bytes: Uint8Array, what: string, lenient: boolean): DecodedDocument {
  return decodeXmlChunks([bytes], what, lenient);
}

function decodeDocument(unpacked: Unpacked, what: string): string {
  return decodeXmlChunks(unpacked.chunks, what, false, true).text;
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
  if (containerRoot === null || hasParserError(containerDoc)) {
    throw new ImportError('MXL_NO_ROOTFILE', 'META-INF/container.xml is not valid XML, so the score cannot be located.');
  }
  const rootfile = findDescendant(containerRoot, 'rootfile') ?? undefined;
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
