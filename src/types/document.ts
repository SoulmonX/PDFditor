export type DocumentKind = 'pdf' | 'docx';

export type WorkspaceMode = 'edit-pdf' | 'pdf-to-word' | 'word-to-pdf' | 'split-pdf';

export interface LoadedDocument {
  id: string;
  name: string;
  size: number;
  kind: DocumentKind;
  lastModified: number;
  bytes: Uint8Array;
  revision: number;
  isModified?: boolean;
}

export type ValidationResult =
  | { ok: true; kind: DocumentKind; buffer: ArrayBuffer }
  | { ok: false; error: string };
