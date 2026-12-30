// CRC-32 (IEEE 802.3, the ZIP checksum). Table driven, one lookup per byte. `crc32Update` lets a document be
// checked chunk by chunk as it is unpacked, so the whole output never has to be held in one buffer for the check.
const TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** The running state before any byte: pass it to the first `crc32Update`. */
export const CRC32_INIT = 0xffffffff;

/** Adds `bytes` to a running CRC state (start from CRC32_INIT) and returns the new state. */
export function crc32Update(state: number, bytes: Uint8Array): number {
  let c = state;
  for (let i = 0; i < bytes.length; i++) c = (TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return c;
}

/** The checksum of a running state, once every byte has been added. */
export function crc32Finish(state: number): number {
  return (state ^ 0xffffffff) >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  return crc32Finish(crc32Update(CRC32_INIT, bytes));
}
