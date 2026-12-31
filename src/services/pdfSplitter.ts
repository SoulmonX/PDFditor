import { PDFDocument } from 'pdf-lib';

export interface SplitSegment {
  partNumber: number; // 1-based
  startPage: number; // 1-based inclusive
  endPage: number; // 1-based inclusive
  pageCount: number;
  fileName: string;
}

import { sanitizeFileStem } from './coaSequenceSolver';

/**
 * Computes ordered split segments from a set of cut positions.
 * Each number `c` in `cutAfterPages` represents a cut between page `c` and page `c + 1`.
 * Optional `customNamesByStartPage` overrides filenames per segment start page,
 * automatically deduplicating collisions so ZIP archives never overwrite files.
 */
export function computeSplitSegments(
  totalPages: number,
  cutAfterPages: Set<number>,
  originalFileName: string,
  customNamesByStartPage?: Record<number, string>,
): SplitSegment[] {
  if (totalPages <= 0) return [];

  const baseName = originalFileName.replace(/\.pdf$/i, '');
  const sortedCuts = Array.from(cutAfterPages)
    .filter((p) => p >= 1 && p < totalPages)
    .sort((a, b) => a - b);

  const boundaries = [0, ...sortedCuts, totalPages];
  const segments: SplitSegment[] = [];
  const usedNames = new Map<string, number>();

  for (let i = 0; i < boundaries.length - 1; i += 1) {
    const startPage = boundaries[i] + 1;
    const endPage = boundaries[i + 1];
    const partNumber = i + 1;
    const rangeLabel =
      startPage === endPage ? `p${startPage}` : `p${startPage}-${endPage}`;

    const rawCustom = customNamesByStartPage?.[startPage];
    const sanitizedStem = rawCustom ? sanitizeFileStem(rawCustom) : '';
    const defaultStem = `${baseName}-part-${String(partNumber).padStart(2, '0')}-${rangeLabel}`;
    const chosenStem = sanitizedStem || defaultStem;

    const lowerKey = chosenStem.toLowerCase();
    const seenCount = usedNames.get(lowerKey) ?? 0;
    usedNames.set(lowerKey, seenCount + 1);
    const finalFileName =
      seenCount === 0 ? `${chosenStem}.pdf` : `${chosenStem}_${seenCount + 1}.pdf`;

    segments.push({
      partNumber,
      startPage,
      endPage,
      pageCount: endPage - startPage + 1,
      fileName: finalFileName,
    });
  }

  return segments;
}

/**
 * Extracts a contiguous page range [startPage..endPage] (1-based inclusive)
 * using pdf-lib's lossless copyPages — preserves original vector graphics,
 * embedded fonts, and full-resolution images with zero quality degradation.
 */
export async function extractLosslessPdfSegment(
  sourceBytes: Uint8Array,
  startPage: number,
  endPage: number,
): Promise<Uint8Array> {
  const sourceDoc = await PDFDocument.load(sourceBytes);
  const outDoc = await PDFDocument.create();

  const indices: number[] = [];
  for (let p = startPage - 1; p <= endPage - 1; p += 1) {
    indices.push(p);
  }

  const copied = await outDoc.copyPages(sourceDoc, indices);
  copied.forEach((page) => outDoc.addPage(page));

  return outDoc.save();
}

/**
 * Builds every split segment losslessly from the source PDF and packages them
 * into a standard Windows/macOS-compatible ZIP archive locally in browser memory.
 */
export async function exportAllSegmentsAsZip(
  sourceBytes: Uint8Array,
  segments: SplitSegment[],
  onProgress?: (completed: number, total: number) => void,
): Promise<Blob> {
  const JSZipModule = await import('jszip');
  const JSZip = JSZipModule.default ?? JSZipModule;

  const sourceDoc = await PDFDocument.load(sourceBytes);
  const zip = new JSZip();

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const outDoc = await PDFDocument.create();
    const indices: number[] = [];
    for (let p = seg.startPage - 1; p <= seg.endPage - 1; p += 1) {
      indices.push(p);
    }

    const copied = await outDoc.copyPages(sourceDoc, indices);
    copied.forEach((page) => outDoc.addPage(page));
    const pdfBytes = await outDoc.save();

    // STORE avoids re-compressing already-compressed PDF streams and opens natively on Windows
    zip.file(seg.fileName, pdfBytes, { compression: 'STORE' });
    onProgress?.(i + 1, segments.length);
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });
}
