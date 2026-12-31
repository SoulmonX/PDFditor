import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from 'pdf-lib';
import type { PdfAnnotation, PdfFontFamily } from '../types/annotations';

// Configure PDF.js to use the locally bundled Web Worker (zero CDN requests)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfJsDocument = pdfjsLib.PDFDocumentProxy;

/**
 * Loads a PDF.js document proxy from a Uint8Array.
 * Always passes a copied buffer (.slice()) so transferring to the Web Worker
 * never detaches the application's master Uint8Array.
 */
export async function loadPdfJsDocument(
  bytes: Uint8Array,
): Promise<{ doc: PdfJsDocument; destroy: () => Promise<void> }> {
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    useWorkerFetch: false,
  });
  const doc = await loadingTask.promise;
  return {
    doc,
    destroy: () => loadingTask.destroy(),
  };
}

/**
 * Renders a single PDF page onto a canvas with HiDPI (devicePixelRatio) clarity.
 * Returns a cancel function to abort the render cleanly if zoom/page changes mid-flight.
 */
export function renderPdfPage(
  pdfDoc: PdfJsDocument,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
): { promise: Promise<{ width: number; height: number }>; cancel: () => void } {
  let cancelled = false;
  let activeRenderTask: pdfjsLib.RenderTask | null = null;

  const promise = (async () => {
    const page = await pdfDoc.getPage(pageNumber);
    if (cancelled) {
      return { width: 0, height: 0 };
    }

    const viewport = page.getViewport({ scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to acquire 2D canvas context.');
    }

    const cssWidth = Math.floor(viewport.width);
    const cssHeight = Math.floor(viewport.height);

    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;

    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    activeRenderTask = page.render({
      canvasContext: context,
      canvas,
      viewport,
    });

    try {
      await activeRenderTask.promise;
    } catch (err) {
      if (
        cancelled ||
        (err instanceof Error && err.name === 'RenderingCancelledException')
      ) {
        return { width: cssWidth, height: cssHeight };
      }
      throw err;
    }

    return { width: cssWidth, height: cssHeight };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (activeRenderTask) {
        activeRenderTask.cancel();
      }
    },
  };
}

function hexToPdfRgb(hex: string) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const r = Number.parseInt(full.slice(0, 2), 16) / 255;
  const g = Number.parseInt(full.slice(2, 4), 16) / 255;
  const b = Number.parseInt(full.slice(4, 6), 16) / 255;
  return rgb(
    Number.isNaN(r) ? 0 : r,
    Number.isNaN(g) ? 0 : g,
    Number.isNaN(b) ? 0 : b,
  );
}

/**
 * Maps a normalized viewport point (nx, ny in 0..1 from top-left of visually rendered page)
 * into PDF user-space coordinates accounting for page rotation (0, 90, 180, 270).
 */
function normalizedToPdfPoint(
  nx: number,
  ny: number,
  pageWidth: number,
  pageHeight: number,
  rotationAngle: number,
): { x: number; y: number } {
  const angle = ((rotationAngle % 360) + 360) % 360;
  switch (angle) {
    case 90:
      return { x: ny * pageWidth, y: nx * pageHeight };
    case 180:
      return { x: (1 - nx) * pageWidth, y: ny * pageHeight };
    case 270:
      return { x: (1 - ny) * pageWidth, y: (1 - nx) * pageHeight };
    default:
      return { x: nx * pageWidth, y: (1 - ny) * pageHeight };
  }
}

/**
 * Flattens all interactive overlay annotations into the PDF binary at exact coordinates.
 */
function resolveStandardFont(
  family: PdfFontFamily,
  bold: boolean,
  italic: boolean,
): StandardFonts {
  if (family === 'times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

export async function flattenAnnotationsToPdf(
  bytes: Uint8Array,
  annotations: PdfAnnotation[],
): Promise<Uint8Array> {
  if (annotations.length === 0) return bytes;

  const pdfDoc = await PDFDocument.load(bytes);
  const fontCache = new Map<StandardFonts, PDFFont>();

  const getEmbeddedFont = async (
    family: PdfFontFamily,
    bold: boolean,
    italic: boolean,
  ): Promise<PDFFont> => {
    const stdFont = resolveStandardFont(family, bold, italic);
    const cached = fontCache.get(stdFont);
    if (cached) return cached;
    const embedded = await pdfDoc.embedFont(stdFont);
    fontCache.set(stdFont, embedded);
    return embedded;
  };

  const pageCount = pdfDoc.getPageCount();

  for (const ann of annotations) {
    const pageIndex = ann.pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= pageCount) continue;

    const page = pdfDoc.getPage(pageIndex);
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const isRotatedSideways = rotation === 90 || rotation === 270;
    const viewWidth = isRotatedSideways ? pageHeight : pageWidth;
    const viewHeight = isRotatedSideways ? pageWidth : pageHeight;

    if (ann.type === 'whiteout' || ann.type === 'highlight' || ann.type === 'rect') {
      const p1 = normalizedToPdfPoint(ann.x, ann.y, pageWidth, pageHeight, rotation);
      const p2 = normalizedToPdfPoint(
        ann.x + ann.width,
        ann.y + ann.height,
        pageWidth,
        pageHeight,
        rotation,
      );
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);

      if (ann.type === 'whiteout') {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: hexToPdfRgb(ann.color),
        });
      } else if (ann.type === 'highlight') {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: hexToPdfRgb(ann.color),
          opacity: 0.35,
        });
      } else {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          borderColor: hexToPdfRgb(ann.color),
          borderWidth: ann.strokeWidth ?? 2,
        });
      }
      continue;
    }

    if (ann.type === 'draw') {
      if (ann.points.length < 2) continue;
      const color = hexToPdfRgb(ann.color);
      for (let i = 1; i < ann.points.length; i += 1) {
        const start = normalizedToPdfPoint(
          ann.points[i - 1].x,
          ann.points[i - 1].y,
          pageWidth,
          pageHeight,
          rotation,
        );
        const end = normalizedToPdfPoint(
          ann.points[i].x,
          ann.points[i].y,
          pageWidth,
          pageHeight,
          rotation,
        );
        page.drawLine({
          start,
          end,
          thickness: ann.strokeWidth,
          color,
        });
      }
      continue;
    }

    if (ann.type === 'text') {
      const font = await getEmbeddedFont(
        ann.fontFamily ?? 'helvetica',
        ann.bold,
        ann.italic ?? false,
      );
      const color = hexToPdfRgb(ann.color);
      const lines = ann.text.split('\n');
      const lineHeight = ann.fontSize * 1.2;

      lines.forEach((line, idx) => {
        if (!line) return;
        // Offset baseline down by ~0.92 * fontSize + line index to match top-left CSS text box
        const nyLine = ann.y + (ann.fontSize * 0.92 + idx * lineHeight) / viewHeight;
        const nxLine = ann.x + 4 / viewWidth;
        const pos = normalizedToPdfPoint(nxLine, nyLine, pageWidth, pageHeight, rotation);

        page.drawText(line, {
          x: pos.x,
          y: pos.y,
          size: ann.fontSize,
          font,
          color,
          rotate: degrees(rotation),
        });
      });
      continue;
    }

    if (ann.type === 'image') {
      const embedded =
        ann.mimeType === 'image/png'
          ? await pdfDoc.embedPng(ann.bytes)
          : await pdfDoc.embedJpg(ann.bytes);

      const p1 = normalizedToPdfPoint(ann.x, ann.y, pageWidth, pageHeight, rotation);
      const p2 = normalizedToPdfPoint(
        ann.x + ann.width,
        ann.y + ann.height,
        pageWidth,
        pageHeight,
        rotation,
      );
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);

      page.drawImage(embedded, {
        x,
        y,
        width: w,
        height: h,
      });
    }
  }

  return pdfDoc.save();
}

/**
 * Rotates a single page (0-based index) by deltaDegrees (default +90° clockwise).
 */
export async function rotatePageInPdf(
  bytes: Uint8Array,
  pageIndex: number,
  deltaDegrees = 90,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes);
  const page = pdfDoc.getPage(pageIndex);
  const currentAngle = page.getRotation().angle;
  const nextAngle = (currentAngle + deltaDegrees + 360) % 360;
  page.setRotation(degrees(nextAngle));
  return pdfDoc.save();
}

/**
 * Deletes a page (0-based index) from the PDF. Throws if only 1 page remains.
 */
export async function deletePageInPdf(
  bytes: Uint8Array,
  pageIndex: number,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes);
  if (pdfDoc.getPageCount() <= 1) {
    throw new Error('Cannot delete the last remaining page of a PDF.');
  }
  pdfDoc.removePage(pageIndex);
  return pdfDoc.save();
}

/**
 * Reorders pages by moving the page at fromIndex to toIndex (both 0-based).
 */
export async function reorderPagesInPdf(
  bytes: Uint8Array,
  fromIndex: number,
  toIndex: number,
): Promise<Uint8Array> {
  if (fromIndex === toIndex) return bytes;

  const sourceDoc = await PDFDocument.load(bytes);
  const pageCount = sourceDoc.getPageCount();
  if (
    fromIndex < 0 ||
    fromIndex >= pageCount ||
    toIndex < 0 ||
    toIndex >= pageCount
  ) {
    return bytes;
  }

  const order = Array.from({ length: pageCount }, (_, i) => i);
  const [moved] = order.splice(fromIndex, 1);
  order.splice(toIndex, 0, moved);

  const reorderedDoc = await PDFDocument.create();
  const copiedPages = await reorderedDoc.copyPages(sourceDoc, order);
  copiedPages.forEach((page) => reorderedDoc.addPage(page));

  return reorderedDoc.save();
}

/**
 * Appends all pages from appendBytes onto the end of baseBytes.
 */
export async function mergePdfIntoDocument(
  baseBytes: Uint8Array,
  appendBytes: Uint8Array,
): Promise<{ bytes: Uint8Array; addedPages: number }> {
  const baseDoc = await PDFDocument.load(baseBytes);
  const appendDoc = await PDFDocument.load(appendBytes);
  const indices = appendDoc.getPageIndices();
  const copiedPages = await baseDoc.copyPages(appendDoc, indices);
  copiedPages.forEach((page) => baseDoc.addPage(page));
  const saved = await baseDoc.save();
  return { bytes: saved, addedPages: indices.length };
}

/**
 * Triggers a local browser download of a PDF Uint8Array.
 */
export function downloadPdfBytes(bytes: Uint8Array, originalFileName: string): void {
  const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const baseName = originalFileName.replace(/\.pdf$/i, '');
  const link = window.document.createElement('a');
  link.href = url;
  link.download = `${baseName}-edited.pdf`;
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
