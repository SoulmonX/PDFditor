import type { DocumentKind, ValidationResult, WorkspaceMode } from '../types/document';

const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB safety guard for browser memory

function hasPdfSignature(bytes: Uint8Array): boolean {
  // "%PDF-" -> 0x25 0x50 0x44 0x46 0x2D
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function hasDocxSignature(bytes: Uint8Array): boolean {
  // OOXML (.docx) is a ZIP archive starting with "PK\x03\x04"
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function getExpectedKinds(mode: WorkspaceMode): DocumentKind[] {
  if (mode === 'word-to-pdf') return ['docx'];
  return ['pdf'];
}

export async function validateLocalFile(
  file: File,
  allowedKinds?: DocumentKind[],
): Promise<ValidationResult> {
  if (!file) {
    return { ok: false, error: 'No file selected.' };
  }

  if (file.size === 0) {
    return { ok: false, error: `"${file.name}" is empty (0 bytes).` };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" exceeds the 100 MB browser-local limit (${formatFileSize(file.size)}).`,
    };
  }

  const lower = file.name.toLowerCase();
  let detectedKind: DocumentKind | null = null;
  if (lower.endsWith('.pdf')) {
    detectedKind = 'pdf';
  } else if (lower.endsWith('.docx')) {
    detectedKind = 'docx';
  } else if (lower.endsWith('.doc')) {
    return {
      ok: false,
      error: 'Legacy .doc files are not supported. Please save the file as .docx first.',
    };
  } else {
    return {
      ok: false,
      error: `Unsupported file type for "${file.name}". Please choose a .pdf or .docx file.`,
    };
  }

  if (allowedKinds && !allowedKinds.includes(detectedKind)) {
    const expected = allowedKinds.map((k) => `.${k}`).join(' or ');
    return {
      ok: false,
      error: `This mode expects a ${expected} file, but you selected "${file.name}".`,
    };
  }

  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer.slice(0, 8));

  if (detectedKind === 'pdf' && !hasPdfSignature(header)) {
    return {
      ok: false,
      error: `"${file.name}" does not have a valid PDF header (%PDF-). The file may be corrupted or renamed.`,
    };
  }

  if (detectedKind === 'docx' && !hasDocxSignature(header)) {
    return {
      ok: false,
      error: `"${file.name}" does not appear to be a valid .docx archive.`,
    };
  }

  return { ok: true, kind: detectedKind, buffer };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}
