// Import error types (task 2.1; D-033 adds UNSUPPORTED_NOTATION, 23 codes in total).

export type ImportErrorCode =
  | 'FILE_UNSUPPORTED_EXTENSION'
  | 'FILE_PDF_NOT_SUPPORTED'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'MXL_INVALID_ZIP'
  | 'MXL_MISSING_CONTAINER'
  | 'MXL_NO_ROOTFILE'
  | 'MXL_ROOTFILE_NOT_FOUND'
  | 'XML_MALFORMED'
  | 'XML_NOT_MUSICXML'
  | 'XML_TIMEWISE_UNSUPPORTED'
  | 'DURATION_UNKNOWN_TYPE'
  | 'DURATION_INVALID_DOT_COUNT'
  | 'TIME_SIG_INVALID'
  | 'SAMPLE_NOT_FOUND'
  | 'SCORE_BUILD_ERROR'
  | 'MEASURE_DURATION_MISMATCH'
  | 'PARSER_NOT_IMPLEMENTED'
  | 'PARSER_LOAD_FAILED'
  | 'UNSUPPORTED_CHORD'
  | 'UNSUPPORTED_VOICE_STRUCTURE'
  | 'UNSUPPORTED_NOTE_DURATION'
  | 'UNSUPPORTED_NOTATION'
  | 'INTERNAL_ERROR';

/** Typed import failure. Messages are plain English, at most 200 characters. */
export class ImportError extends Error {
  // Declared explicitly: erasableSyntaxOnly forbids constructor parameter properties.
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}

/** The only other named error class. Always carries code TIME_SIG_INVALID. */
export class InvalidTimeSignatureError extends ImportError {
  constructor(message: string) {
    super('TIME_SIG_INVALID', message);
    this.name = 'InvalidTimeSignatureError';
  }
}
