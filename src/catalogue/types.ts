// Types for the hymn catalogue (public/catalogue/cac-catalogue.json). See docs/architecture/cac-catalogue.md.
// Separate entities: Hymn (text), Tune (melody), Edition and EditionEntry (a printed number), Score, and the
// RightsRecord that gates every field that could be copyrighted. A hymn number is never an id.

export const CURRENT_SCHEMA_VERSION = 1;

export type RightsStatus = 'public-domain-verified' | 'licensed' | 'permission-granted' | 'unknown' | 'restricted';
export type RightsSubjectType = 'hymn-text' | 'tune' | 'arrangement' | 'score' | 'edition-listing';

export interface PermittedUses {
  listMetadata: boolean;
  showFirstLine: boolean;
  showFullLyrics: boolean;
  publishScore: boolean;
}

export interface RightsRecord {
  id: string;
  subjectType: RightsSubjectType;
  subjectId: string;
  status: RightsStatus;
  /** Required when status is `licensed`. */
  licence: string | null;
  licenceUrl: string | null;
  /** Required when status is `permission-granted`: a reference id only. The evidence itself is kept privately. */
  evidenceRef: string | null;
  /** The exact notice that must be shown with the asset (for example a copyright line), or null. */
  notice: string | null;
  /** Where the rights statement comes from: a text or a URL. */
  source: string;
  uses: PermittedUses;
  /**
   * True when the only basis for this status is the rights statement in the score file's own source, with no
   * independent check. The status and the permitted uses are unchanged; the wording shown to the reader says so.
   */
  sourceStatedOnly?: boolean;
}

export interface Topic {
  id: string;
  name: string;
  source: string;
}

export interface Hymn {
  id: string;
  title: string;
  altTitles: string[];
  /** Null unless the hymn-text rights allow showFirstLine. */
  firstLine: string | null;
  /** Full text. Allowed only when the hymn-text rights allow showFullLyrics. */
  lyrics?: string;
  language: string;
  author: string | null;
  /** Topic ids. */
  topics: string[];
  /** The text's metre, for example "8.6.8.6" or "8.7.8.7 D". Null when unknown. */
  metre: string | null;
  /** A caveat about the record, shown with the result. */
  notes?: string;
  demo?: boolean;
}

export interface Tune {
  id: string;
  name: string;
  altNames: string[];
  composer: string | null;
  metre: string | null;
  demo?: boolean;
}

export type AssociationRole = 'primary' | 'alternative';
export type AssociationVerification = 'unverified' | 'source-stated' | 'musically-verified' | 'disputed';

/** What kind of source states an association: a primary one (a hymnal), a secondary one (an article), or the library's own provenance record. */
export type AssociationSourceKind = 'primary' | 'secondary' | 'library-provenance';

export interface AssociationSource {
  name: string;
  /** Absent means the kind is not recorded. */
  kind?: AssociationSourceKind;
  url: string | null;
  note: string;
}

export interface HymnTuneAssociation {
  id: string;
  hymnId: string;
  tuneId: string;
  role: AssociationRole;
  /** For example "all" or "1,2,4". Null means the source does not say. */
  verses: string | null;
  editionId: string | null;
  source: AssociationSource;
  verification: AssociationVerification;
  notes: string | null;
  demo?: boolean;
}

export interface Edition {
  id: string;
  /** Used in queries such as "Demo A 5". */
  shortName: string;
  title: string;
  publisher: string | null;
  year: number | null;
  version: string | null;
  language: string;
  sourceEvidence: string;
  rightsStatus: RightsStatus;
  demo?: boolean;
}

export interface EditionEntry {
  editionId: string;
  /** Edition-local, so "123a" is valid. Never an id. */
  number: string;
  hymnId: string;
  printedTitle: string | null;
  printedFirstLine: string | null;
  /** Tune names as printed. Free text; never used to create an association. */
  tuneRefs: string[];
  demo?: boolean;
}

export interface Score {
  id: string;
  hymnId: string;
  tuneId: string | null;
  arrangement: string | null;
  key: string;
  version: string;
  format: 'MXL' | 'MusicXML';
  /** The id of the entry in public/library/catalogue.json that holds the file. */
  libraryEntryId: string | null;
  file: string | null;
  sha256: string;
  playable: boolean;
  demo?: boolean;
}

export type VerificationSubjectType = 'hymn' | 'tune' | 'association' | 'score' | 'edition';
export type VerificationField = 'metadata' | 'lyrics' | 'score' | 'notation';

export interface VerificationRecord {
  subjectType: VerificationSubjectType;
  subjectId: string;
  field: VerificationField;
  checker: string;
  date: string;
  result: 'pass' | 'fail' | 'partial';
  notes: string;
}

export interface HymnCatalogue {
  schemaVersion: number;
  dataVersion: string;
  editions: Edition[];
  editionEntries: EditionEntry[];
  hymns: Hymn[];
  tunes: Tune[];
  associations: HymnTuneAssociation[];
  scores: Score[];
  topics: Topic[];
  rights: RightsRecord[];
  verifications: VerificationRecord[];
}

/** A request from a singer. Stored only in this browser; it is never part of the catalogue file. */
export interface CommunityRequest {
  id: string;
  requestedTitle: string;
  requestedNumber: string | null;
  editionId: string | null;
  tuneOrFirstLine: string | null;
  requesterSource: string;
  createdAt: string;
  moderationStatus: 'submitted' | 'triaged' | 'accepted' | 'rejected';
  rightsReviewStatus: 'not-reviewed' | 'in-review' | 'cleared' | 'blocked';
}

/** The part of a library entry the catalogue needs to check a score against. */
export interface LibraryRef {
  id: string;
  sha256: string;
  /** When given, a score that points to this entry must use the same format. */
  format?: 'MXL' | 'MusicXML';
  /** When given, a score that points to this entry must belong to this hymn. */
  hymnId?: string;
}
