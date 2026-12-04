import type { ImportSource } from '../state/importState.ts'

/** Extension shown on the Share button: the real file's own, `.musicxml` for a sample, else null. */
export function shareExtension(source: ImportSource): string | null {
  if (source.file !== undefined) {
    const match = /\.([A-Za-z0-9]+)$/.exec(source.file.name)
    return match === null ? null : `.${match[1]!.toLowerCase()}`
  }
  return source.kind === 'sample' && source.sampleName !== undefined ? '.musicxml' : null
}
