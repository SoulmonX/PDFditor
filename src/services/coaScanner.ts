import type { PdfJsDocument } from './pdfEngine';
import {
  detectCoaHeaderKeyword,
  extractCoaFileStem,
  parsePageNumberFromText,
  solveCoaCuts,
  type CoaDetectionRule,
  type CoaScanZone,
  type CoaSolveResult,
  type PageScanEvidence,
} from './coaSequenceSolver';

export interface CoaScanOptions {
  zone: CoaScanZone;
  rule: CoaDetectionRule;
  autoNameByBatch: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: CoaScanProgress) => void;
}

export interface CoaScanProgress {
  phase: 'init-ocr' | 'scanning-pages' | 'naming-coas';
  current: number;
  total: number;
  detectedSoFar: number;
  usedOcrCount: number;
}

export interface CoaAutoDetectOutput {
  solveResult: CoaSolveResult;
  suggestedNamesByStartPage: Record<number, string>;
  usedOcrPages: number;
  usedTextLayerPages: number;
}

interface NormalizedRect {
  x0: number; // 0..1 from left
  y0: number; // 0..1 from top
  x1: number; // 0..1 from left
  y1: number; // 0..1 from top
}

function getZoneRects(zone: CoaScanZone): NormalizedRect[] {
  switch (zone) {
    case 'top-right':
      return [{ x0: 0.48, y0: 0.0, x1: 1.0, y1: 0.16 }];
    case 'bottom-right':
      return [{ x0: 0.48, y0: 0.84, x1: 1.0, y1: 1.0 }];
    case 'top-only':
      return [{ x0: 0.0, y0: 0.0, x1: 1.0, y1: 0.16 }];
    case 'bottom-only':
      return [{ x0: 0.0, y0: 0.84, x1: 1.0, y1: 1.0 }];
    case 'top-bottom':
    default:
      return [
        { x0: 0.0, y0: 0.0, x1: 1.0, y1: 0.16 },
        { x0: 0.0, y0: 0.84, x1: 1.0, y1: 1.0 },
      ];
  }
}

/**
 * Tier 1: Fast native PDF text extraction restricted to normalized ROI rectangles.
 * Returns empty string if the page is an image-only scan.
 */
async function extractNativeTextInRects(
  pdfDoc: PdfJsDocument,
  pageNumber: number,
  rects: NormalizedRect[],
): Promise<{ roiText: string; hasAnyText: boolean }> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  let totalChars = 0;
  const matchedStrings: string[] = [];

  for (const item of textContent.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    totalChars += item.str.trim().length;

    const tx = item.transform;
    const xPdf = tx[4];
    const yPdf = tx[5];

    // Convert PDF bottom-left coordinates into normalized top-left coordinates
    const normX = Math.max(0, Math.min(1, xPdf / viewport.width));
    const normY = Math.max(0, Math.min(1, 1 - yPdf / viewport.height));

    const inAnyRect = rects.some(
      (r) => normX >= r.x0 && normX <= r.x1 && normY >= r.y0 && normY <= r.y1,
    );
    if (inAnyRect) {
      matchedStrings.push(item.str);
    }
  }

  return {
    roiText: matchedStrings.join(' '),
    hasAnyText: totalChars >= 6,
  };
}

/**
 * Renders a PDF page onto an offscreen canvas at ~150 DPI, crops the requested ROI
 * strip(s) into a compact stacked canvas, and enhances contrast for crisp OCR.
 */
async function renderCroppedStripCanvas(
  pdfDoc: PdfJsDocument,
  pageNumber: number,
  rects: NormalizedRect[],
  scale = 2.0,
): Promise<HTMLCanvasElement> {
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = Math.ceil(viewport.width);
  fullCanvas.height = Math.ceil(viewport.height);
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!fullCtx) {
    throw new Error('Could not acquire 2D canvas context for OCR.');
  }

  fullCtx.fillStyle = '#FFFFFF';
  fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);

  await page.render({
    canvasContext: fullCtx,
    canvas: fullCanvas,
    viewport,
  }).promise;

  // Compute stacked output canvas size
  const padY = 12;
  const crops = rects.map((r) => {
    const sx = Math.floor(r.x0 * fullCanvas.width);
    const sy = Math.floor(r.y0 * fullCanvas.height);
    const sw = Math.max(1, Math.ceil((r.x1 - r.x0) * fullCanvas.width));
    const sh = Math.max(1, Math.ceil((r.y1 - r.y0) * fullCanvas.height));
    return { sx, sy, sw, sh };
  });

  const outWidth = Math.max(...crops.map((c) => c.sw));
  const outHeight =
    crops.reduce((sum, c) => sum + c.sh, 0) + padY * Math.max(0, crops.length - 1);

  const stripCanvas = document.createElement('canvas');
  stripCanvas.width = outWidth;
  stripCanvas.height = outHeight;
  const stripCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
  if (!stripCtx) {
    throw new Error('Could not create cropped OCR canvas.');
  }

  stripCtx.fillStyle = '#FFFFFF';
  stripCtx.fillRect(0, 0, outWidth, outHeight);

  let dy = 0;
  for (const crop of crops) {
    stripCtx.drawImage(
      fullCanvas,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      dy,
      crop.sw,
      crop.sh,
    );
    dy += crop.sh + padY;
  }

  // Light contrast boost (grayscale + gentle push toward pure white/black)
  const imgData = stripCtx.getImageData(0, 0, outWidth, outHeight);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const boosted = lum > 205 ? 255 : lum < 95 ? 0 : lum;
    data[i] = boosted;
    data[i + 1] = boosted;
    data[i + 2] = boosted;
  }
  stripCtx.putImageData(imgData, 0, 0);

  // Release full-page canvas memory immediately
  fullCanvas.width = 0;
  fullCanvas.height = 0;

  return stripCanvas;
}

/**
 * Lazy-initializes a single local-only Tesseract.js worker pointing to /ocr/
 * (zero CDN requests, works completely offline).
 */
async function createLocalOcrWorker() {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const origin = window.location.origin;

  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: `${origin}/ocr/worker.min.js`,
    corePath: `${origin}/ocr/core`,
    langPath: `${origin}/ocr/lang`,
    gzip: true,
    workerBlobURL: false,
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
  });

  return worker;
}

/**
 * Scans all pages of a PDF batch to detect COA split boundaries (and optionally
 * Batch/Lot filenames from Page 1 of each COA) 100% locally in the browser.
 */
export async function scanPdfForCoaCuts(
  pdfDoc: PdfJsDocument,
  pageCount: number,
  options: CoaScanOptions,
): Promise<CoaAutoDetectOutput> {
  const rects = getZoneRects(options.zone);
  const evidenceList: PageScanEvidence[] = [];

  let ocrWorker: Awaited<ReturnType<typeof createLocalOcrWorker>> | null = null;
  let usedOcrPages = 0;
  let usedTextLayerPages = 0;
  let detectedStartsSoFar = 0;

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      if (options.signal?.aborted) {
        throw new DOMException('Scan cancelled by user.', 'AbortError');
      }

      const native = await extractNativeTextInRects(pdfDoc, pageNumber, rects);
      let rawText = native.roiText;
      let source: 'text-layer' | 'ocr' = 'text-layer';

      if (native.hasAnyText) {
        usedTextLayerPages += 1;
      } else {
        // Image-only scanned page -> initialize local Tesseract worker once
        if (!ocrWorker) {
          options.onProgress?.({
            phase: 'init-ocr',
            current: pageNumber,
            total: pageCount,
            detectedSoFar: Math.max(1, detectedStartsSoFar),
            usedOcrCount: usedOcrPages,
          });
          ocrWorker = await createLocalOcrWorker();
          if (options.signal?.aborted) {
            throw new DOMException('Scan cancelled by user.', 'AbortError');
          }
        }

        const stripCanvas = await renderCroppedStripCanvas(pdfDoc, pageNumber, rects);
        const result = await ocrWorker.recognize(stripCanvas);
        stripCanvas.width = 0;
        stripCanvas.height = 0;

        rawText = result.data.text ?? '';
        source = 'ocr';
        usedOcrPages += 1;
      }

      const parsed = parsePageNumberFromText(rawText);
      const hasCoaHeader = detectCoaHeaderKeyword(rawText);
      if (parsed?.current === 1 || (pageNumber === 1 && detectedStartsSoFar === 0)) {
        detectedStartsSoFar += 1;
      }

      evidenceList.push({
        pageNumber,
        source,
        rawText,
        parsed,
        hasCoaHeader,
      });

      options.onProgress?.({
        phase: 'scanning-pages',
        current: pageNumber,
        total: pageCount,
        detectedSoFar: Math.max(1, detectedStartsSoFar),
        usedOcrCount: usedOcrPages,
      });
    }

    const solveResult = solveCoaCuts(evidenceList, options.rule);
    const suggestedNamesByStartPage: Record<number, string> = {};

    // Optional pass: extract Batch / Lot / Product name from top 35% of Page 1 of each COA
    if (options.autoNameByBatch) {
      const startPages = [1, ...solveResult.cutAfterPages.map((c) => c + 1)];
      const headerRect: NormalizedRect[] = [{ x0: 0.0, y0: 0.0, x1: 1.0, y1: 0.36 }];

      for (let i = 0; i < startPages.length; i += 1) {
        if (options.signal?.aborted) {
          throw new DOMException('Scan cancelled by user.', 'AbortError');
        }
        const startPage = startPages[i];
        options.onProgress?.({
          phase: 'naming-coas',
          current: i + 1,
          total: startPages.length,
          detectedSoFar: startPages.length,
          usedOcrCount: usedOcrPages,
        });

        const nativeHeader = await extractNativeTextInRects(pdfDoc, startPage, headerRect);
        let headerText = nativeHeader.roiText;

        if (!nativeHeader.hasAnyText) {
          if (!ocrWorker) {
            ocrWorker = await createLocalOcrWorker();
          }
          const headerCanvas = await renderCroppedStripCanvas(
            pdfDoc,
            startPage,
            headerRect,
            2.0,
          );
          const ocrRes = await ocrWorker.recognize(headerCanvas);
          headerCanvas.width = 0;
          headerCanvas.height = 0;
          headerText = ocrRes.data.text ?? '';
        }

        const stem = extractCoaFileStem(headerText);
        if (stem) {
          suggestedNamesByStartPage[startPage] = `${stem}.pdf`;
        }
      }
    }

    return {
      solveResult,
      suggestedNamesByStartPage,
      usedOcrPages,
      usedTextLayerPages,
    };
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate().catch(() => {
        // Ignore termination errors
      });
    }
  }
}
