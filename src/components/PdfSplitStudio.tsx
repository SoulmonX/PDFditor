import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RotateCcw,
  ScanSearch,
  Scissors,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CoaDetectionRule,
  CoaScanZone,
  PageReviewAnnotation,
} from '../services/coaSequenceSolver';
import type { CoaScanProgress } from '../services/coaScanner';
import { triggerBlobDownload } from '../services/documentExporter';
import { renderPdfPage, type PdfJsDocument } from '../services/pdfEngine';
import {
  computeSplitSegments,
  exportAllSegmentsAsZip,
  extractLosslessPdfSegment,
  type SplitSegment,
} from '../services/pdfSplitter';
import type { LoadedDocument } from '../types/document';

const PART_BADGE_COLORS = [
  'bg-[#181715] text-[#FBF9F4] dark:bg-[#F2EDE4] dark:text-[#151412]',
  'bg-[#E04826] text-white dark:bg-[#F25C3B] dark:text-white',
  'bg-[#1D6F52] text-white dark:bg-[#2F9E77] dark:text-white',
  'bg-[#2563EB] text-white dark:bg-[#3B82F6] dark:text-white',
  'bg-[#7C3AED] text-white dark:bg-[#8B5CF6] dark:text-white',
  'bg-[#B45309] text-white dark:bg-[#D97706] dark:text-white',
];

interface SplitPageTileProps {
  pdfDoc: PdfJsDocument;
  pageNumber: number;
  partNumber: number;
  revision: number;
  annotation?: PageReviewAnnotation;
  onInspect: (pageNumber: number) => void;
}

function SplitPageTile({
  pdfDoc,
  pageNumber,
  partNumber,
  revision,
  annotation,
  onInspect,
}: SplitPageTileProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 12);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || isVisible) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible || !canvasRef.current) return;
    const render = renderPdfPage(pdfDoc, pageNumber, canvasRef.current, 0.34);
    render.promise.catch(() => {
      // Ignore cancellation on quick switches
    });
    return () => render.cancel();
  }, [pdfDoc, pageNumber, revision, isVisible]);

  const badgeClass = PART_BADGE_COLORS[(partNumber - 1) % PART_BADGE_COLORS.length];
  const needsReview = annotation?.confidence === 'review';

  return (
    <div
      ref={containerRef}
      onClick={() => onInspect(pageNumber)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onInspect(pageNumber);
        }
      }}
      title={
        annotation?.reason
          ? `${annotation.reason} — click to inspect page ${pageNumber}`
          : `Click to zoom in and inspect page ${pageNumber}`
      }
      className={`group relative flex w-[142px] shrink-0 cursor-pointer flex-col items-center rounded-lg border bg-[#FBF9F4] p-2.5 shadow-xs transition-all hover:-translate-y-0.5 dark:bg-[#191816] ${
        needsReview
          ? 'border-[#D97706] ring-1 ring-[#D97706]/35 hover:border-[#B45309] dark:border-[#F59E0B] dark:ring-[#F59E0B]/30'
          : 'border-[#D8D0C0] hover:border-[#181715] dark:border-[#2E2A25] dark:hover:border-[#F2EDE4]'
      }`}
    >
      <div className="mb-2 flex w-full items-center justify-between">
        <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badgeClass}`}>
          PART {String(partNumber).padStart(2, '0')}
        </span>
        <span className="font-mono text-[10px] text-[#7A7265] dark:text-[#8E8578]">
          P.{String(pageNumber).padStart(2, '0')}
        </span>
      </div>

      <div className="relative flex h-[168px] w-full items-center justify-center overflow-hidden rounded-xs border border-[#E5DEC9] bg-white dark:border-[#2A2723]">
        <canvas ref={canvasRef} className="max-h-full max-w-full object-contain" />

        {/* Auto-detect OCR/text confidence badge */}
        {annotation && (
          <div className="pointer-events-none absolute right-1 bottom-1">
            {needsReview ? (
              <span className="inline-flex items-center gap-0.5 rounded bg-[#D97706] px-1.5 py-0.5 font-mono text-[9px] font-bold text-white shadow-xs">
                <AlertTriangle className="h-2.5 w-2.5" />
                CHECK
              </span>
            ) : (
              <span className="rounded bg-[#1D6F52]/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white shadow-xs">
                {annotation.label}
              </span>
            )}
          </div>
        )}

        {/* Hover Zoom Loupe Pill */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#181715]/0 opacity-0 transition-all group-hover:bg-[#181715]/25 group-hover:opacity-100">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#181715]/90 px-2.5 py-1 font-mono text-[10px] font-medium text-[#FBF9F4] shadow-sm">
            <ZoomIn className="h-3 w-3" />
            ZOOM
          </span>
        </div>
      </div>
    </div>
  );
}

interface PageLoupeModalProps {
  pdfDoc: PdfJsDocument;
  pageNumber: number;
  pageCount: number;
  partNumber: number;
  hasCutBefore: boolean;
  hasCutAfter: boolean;
  onChangePage: (nextPage: number) => void;
  onToggleCut: (afterPage: number) => void;
  onClose: () => void;
}

const LOUPE_ZOOM_STEPS = [0.5, 0.75, 1.0, 1.3, 1.6];

function PageLoupeModal({
  pdfDoc,
  pageNumber,
  pageCount,
  partNumber,
  hasCutBefore,
  hasCutAfter,
  onChangePage,
  onToggleCut,
  onClose,
}: PageLoupeModalProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fitMode, setFitMode] = useState(true);
  const [zoom, setZoom] = useState(0.75);

  // Auto-calculate exact whole-page fit scale whenever fitMode is active, page changes, or window resizes
  useEffect(() => {
    if (!fitMode) return;
    let cancelled = false;

    const computeFitScale = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const unscaled = page.getViewport({ scale: 1 });
        const container = bodyRef.current;
        if (!container) return;

        const availW = Math.max(240, container.clientWidth - 32);
        const availH = Math.max(240, container.clientHeight - 32);
        const rawScale = Math.min(availW / unscaled.width, availH / unscaled.height);
        const clamped = Math.round(Math.max(0.3, Math.min(1.8, rawScale)) * 1000) / 1000;
        setZoom(clamped);
      } catch {
        // Ignore if page fetch is aborted
      }
    };

    void computeFitScale();
    const onResize = () => {
      void computeFitScale();
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [pdfDoc, pageNumber, fitMode]);

  useEffect(() => {
    if (!canvasRef.current) return;
    const render = renderPdfPage(pdfDoc, pageNumber, canvasRef.current, zoom);
    render.promise.catch(() => {
      // Ignore cancellation when changing zoom or page
    });
    return () => render.cancel();
  }, [pdfDoc, pageNumber, zoom]);

  // Keyboard navigation: Escape to close, Left/Right arrows to flip pages
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && pageNumber > 1) {
        e.preventDefault();
        onChangePage(pageNumber - 1);
      } else if (e.key === 'ArrowRight' && pageNumber < pageCount) {
        e.preventDefault();
        onChangePage(pageNumber + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pageNumber, pageCount, onChangePage, onClose]);

  const handleZoomOut = () => {
    setFitMode(false);
    const lower = [...LOUPE_ZOOM_STEPS].reverse().find((s) => s < zoom - 0.02);
    setZoom(lower ?? LOUPE_ZOOM_STEPS[0]);
  };

  const handleZoomIn = () => {
    setFitMode(false);
    const higher = LOUPE_ZOOM_STEPS.find((s) => s > zoom + 0.02);
    setZoom(higher ?? LOUPE_ZOOM_STEPS[LOUPE_ZOOM_STEPS.length - 1]);
  };

  const badgeClass = PART_BADGE_COLORS[(partNumber - 1) % PART_BADGE_COLORS.length];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview page ${pageNumber}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121110]/45 p-4 backdrop-blur-[2px]"
    >
      {/* Compact Centered Preview Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[84vh] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border border-[#CFC6B4] bg-[#FBF9F4] shadow-2xl dark:border-[#322E29] dark:bg-[#191816]"
      >
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#DDD6C7] bg-[#F5F1E8] px-3.5 py-2.5 dark:border-[#2A2723] dark:bg-[#151412]">
          <div className="flex items-center gap-2">
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badgeClass}`}
            >
              PART {String(partNumber).padStart(2, '0')}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={pageNumber <= 1}
                onClick={() => onChangePage(pageNumber - 1)}
                aria-label="Previous page"
                className="flex h-6 w-6 items-center justify-center rounded border border-[#D8D0C0] text-[#4C473F] hover:border-[#181715] disabled:opacity-35 dark:border-[#322E29] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[70px] text-center font-mono text-xs text-[#181715] dark:text-[#F2EDE4]">
                P.{pageNumber} <span className="text-[#8E8578]">/ {pageCount}</span>
              </span>
              <button
                type="button"
                disabled={pageNumber >= pageCount}
                onClick={() => onChangePage(pageNumber + 1)}
                aria-label="Next page"
                className="flex h-6 w-6 items-center justify-center rounded border border-[#D8D0C0] text-[#4C473F] hover:border-[#181715] disabled:opacity-35 dark:border-[#322E29] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-full border border-[#D8D0C0] bg-[#FBF9F4] px-1 py-0.5 dark:border-[#322E29] dark:bg-[#1E1C1A]">
              <button
                type="button"
                disabled={!fitMode && zoom <= LOUPE_ZOOM_STEPS[0]}
                onClick={handleZoomOut}
                title="Zoom out"
                className="flex h-5 w-5 items-center justify-center rounded-full text-[#4C473F] hover:bg-[#EFE9DC] disabled:opacity-35 dark:text-[#BDB4A6] dark:hover:bg-[#2A2723]"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <span className="min-w-[38px] text-center font-mono text-[10px] font-medium text-[#181715] dark:text-[#F2EDE4]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                disabled={!fitMode && zoom >= LOUPE_ZOOM_STEPS[LOUPE_ZOOM_STEPS.length - 1]}
                onClick={handleZoomIn}
                title="Zoom in"
                className="flex h-5 w-5 items-center justify-center rounded-full text-[#4C473F] hover:bg-[#EFE9DC] disabled:opacity-35 dark:text-[#BDB4A6] dark:hover:bg-[#2A2723]"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setFitMode(true)}
                title="Fit whole page in preview"
                className={`ml-0.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                  fitMode
                    ? 'bg-[#181715] text-[#FBF9F4] dark:bg-[#F2EDE4] dark:text-[#141311]'
                    : 'text-[#6A6358] hover:bg-[#EFE9DC] dark:text-[#9A9184] dark:hover:bg-[#2A2723]'
                }`}
              >
                FIT
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#7A7265] hover:bg-[#E7E0D1] hover:text-[#181715] dark:text-[#9A9184] dark:hover:bg-[#26231F] dark:hover:text-[#F2EDE4]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Sheet Preview Body */}
        <div
          ref={bodyRef}
          className={`drafting-mat flex flex-1 justify-center overflow-auto p-4 ${
            fitMode ? 'items-center' : 'items-start'
          }`}
        >
          <div className="rounded-xs border border-[#D8D0C0] bg-white shadow-md dark:border-[#2E2A25]">
            <canvas ref={canvasRef} className="block" />
          </div>
        </div>

        {/* Compact Footer Cut Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-[#DDD6C7] bg-[#F5F1E8] px-3.5 py-2.5 dark:border-[#2A2723] dark:bg-[#151412]">
          <span className="font-mono text-[10px] text-[#7A7265] dark:text-[#8E8578]">
            ← / → flip · ESC close
          </span>

          <div className="flex items-center gap-1.5">
            {pageNumber > 1 && (
              <button
                type="button"
                onClick={() => onToggleCut(pageNumber - 1)}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                  hasCutBefore
                    ? 'border-[#E04826] bg-[#E04826] text-white dark:border-[#F25C3B] dark:bg-[#F25C3B]'
                    : 'border-[#D8D0C0] bg-[#FBF9F4] text-[#2A2723] hover:border-[#E04826] dark:border-[#322E29] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F25C3B]'
                }`}
              >
                <Scissors className="h-3 w-3" />
                <span>{hasCutBefore ? 'Cut Before ✓' : 'Cut Before'}</span>
              </button>
            )}

            {pageNumber < pageCount && (
              <button
                type="button"
                onClick={() => onToggleCut(pageNumber)}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                  hasCutAfter
                    ? 'border-[#E04826] bg-[#E04826] text-white dark:border-[#F25C3B] dark:bg-[#F25C3B]'
                    : 'border-[#D8D0C0] bg-[#FBF9F4] text-[#2A2723] hover:border-[#E04826] dark:border-[#322E29] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F25C3B]'
                }`}
              >
                <Scissors className="h-3 w-3" />
                <span>{hasCutAfter ? 'Cut After ✓' : 'Cut After'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PdfSplitStudioProps {
  document: LoadedDocument;
  pdfDoc: PdfJsDocument;
  pageCount: number;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function PdfSplitStudio({
  document,
  pdfDoc,
  pageCount,
  onNotify,
  onError,
}: PdfSplitStudioProps) {
  const [cutAfterPages, setCutAfterPages] = useState<Set<number>>(() => new Set());
  const [customNamesByStartPage, setCustomNamesByStartPage] = useState<Record<number, string>>({});
  const [inspectedPage, setInspectedPage] = useState<number | null>(null);
  const [downloadingPart, setDownloadingPart] = useState<number | null>(null);
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);

  // Auto-Detect COA state
  const [showAutoPopover, setShowAutoPopover] = useState(false);
  const [scanZone, setScanZone] = useState<CoaScanZone>('top-bottom');
  const [detectionRule, setDetectionRule] = useState<CoaDetectionRule>('page-numbering');
  const [autoNameByBatch, setAutoNameByBatch] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<CoaScanProgress | null>(null);
  const [annotations, setAnnotations] = useState<Record<number, PageReviewAnnotation>>({});
  const [flaggedPages, setFlaggedPages] = useState<number[]>([]);
  const [flaggedCursor, setFlaggedCursor] = useState(0);
  const [scanSummary, setScanSummary] = useState<{
    coaCount: number;
    ocrPages: number;
    textPages: number;
  } | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Reset cuts, modal, and auto-detect state when a new PDF is opened
  useEffect(() => {
    scanAbortRef.current?.abort();
    setCutAfterPages(new Set());
    setCustomNamesByStartPage({});
    setInspectedPage(null);
    setAnnotations({});
    setFlaggedPages([]);
    setFlaggedCursor(0);
    setScanSummary(null);
    setShowAutoPopover(false);
  }, [document.id]);

  // Cleanup any in-flight OCR worker on unmount
  useEffect(() => {
    return () => {
      scanAbortRef.current?.abort();
    };
  }, []);

  const segments = useMemo(
    () =>
      computeSplitSegments(
        pageCount,
        cutAfterPages,
        document.name,
        customNamesByStartPage,
      ),
    [pageCount, cutAfterPages, document.name, customNamesByStartPage],
  );

  // Map each 1-based page number to its current 1-based part number
  const pageToPart = useMemo(() => {
    const map = new Map<number, number>();
    for (const seg of segments) {
      for (let p = seg.startPage; p <= seg.endPage; p += 1) {
        map.set(p, seg.partNumber);
      }
    }
    return map;
  }, [segments]);

  const toggleCut = (afterPage: number) => {
    setCutAfterPages((prev) => {
      const next = new Set(prev);
      if (next.has(afterPage)) {
        next.delete(afterPage);
      } else {
        next.add(afterPage);
      }
      return next;
    });
  };

  const handleCutEveryPage = () => {
    const all = new Set<number>();
    for (let p = 1; p < pageCount; p += 1) {
      all.add(p);
    }
    setCutAfterPages(all);
  };

  const handleClearCuts = () => {
    setCutAfterPages(new Set());
    setCustomNamesByStartPage({});
    setAnnotations({});
    setFlaggedPages([]);
    setScanSummary(null);
  };

  const handleRunAutoDetect = async () => {
    if (isScanning || pageCount <= 1) return;
    setShowAutoPopover(false);
    setIsScanning(true);
    setScanProgress({
      phase: 'scanning-pages',
      current: 0,
      total: pageCount,
      detectedSoFar: 1,
      usedOcrCount: 0,
    });

    const controller = new AbortController();
    scanAbortRef.current = controller;

    try {
      const { scanPdfForCoaCuts } = await import('../services/coaScanner');
      const output = await scanPdfForCoaCuts(pdfDoc, pageCount, {
        zone: scanZone,
        rule: detectionRule,
        autoNameByBatch,
        signal: controller.signal,
        onProgress: (p) => setScanProgress(p),
      });

      setCutAfterPages(new Set(output.solveResult.cutAfterPages));
      setAnnotations(output.solveResult.annotations);
      setFlaggedPages(output.solveResult.flaggedPages);
      setFlaggedCursor(0);
      setCustomNamesByStartPage(output.suggestedNamesByStartPage);
      setScanSummary({
        coaCount: output.solveResult.detectedCoaCount,
        ocrPages: output.usedOcrPages,
        textPages: output.usedTextLayerPages,
      });

      const flagNote =
        output.solveResult.flaggedPages.length > 0
          ? ` (${output.solveResult.flaggedPages.length} page${output.solveResult.flaggedPages.length === 1 ? '' : 's'} flagged for quick check)`
          : '';
      onNotify(
        `Detected ${output.solveResult.detectedCoaCount} COA${output.solveResult.detectedCoaCount === 1 ? '' : 's'} across ${pageCount} pages${flagNote}.`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onNotify('Auto-detect scan cancelled.');
      } else {
        onError(
          err instanceof Error ? err.message : 'Auto-detect COA scan failed.',
        );
      }
    } finally {
      setIsScanning(false);
      setScanProgress(null);
      scanAbortRef.current = null;
    }
  };

  const handleCancelScan = () => {
    scanAbortRef.current?.abort();
  };

  const handleJumpNextFlagged = () => {
    if (flaggedPages.length === 0) return;
    const targetPage = flaggedPages[flaggedCursor % flaggedPages.length];
    setInspectedPage(targetPage);
    setFlaggedCursor((prev) => (prev + 1) % flaggedPages.length);
  };

  const handleRenameSegment = (startPage: number, nextRawName: string) => {
    setCustomNamesByStartPage((prev) => ({
      ...prev,
      [startPage]: nextRawName,
    }));
  };

  const handleDownloadSegment = async (seg: SplitSegment) => {
    if (downloadingPart !== null || isZipping) return;
    setDownloadingPart(seg.partNumber);
    try {
      const bytes = await extractLosslessPdfSegment(
        document.bytes,
        seg.startPage,
        seg.endPage,
      );
      const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
      triggerBlobDownload(blob, seg.fileName);
      onNotify(`Downloaded "${seg.fileName}" (lossless quality).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to extract PDF segment.');
    } finally {
      setDownloadingPart(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (isZipping || downloadingPart !== null || segments.length === 0) return;
    setIsZipping(true);
    setZipProgress({ done: 0, total: segments.length });
    try {
      const zipBlob = await exportAllSegmentsAsZip(
        document.bytes,
        segments,
        (done, total) => setZipProgress({ done, total }),
      );
      const baseName = document.name.replace(/\.pdf$/i, '');
      const zipName = `${baseName}-split-${segments.length}-parts.zip`;
      triggerBlobDownload(zipBlob, zipName);
      onNotify(`Downloaded "${zipName}" with ${segments.length} pristine PDFs.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create ZIP archive.');
    } finally {
      setIsZipping(false);
      setZipProgress(null);
    }
  };

  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* High-Resolution Single-Page Zoom Loupe Modal */}
      {inspectedPage !== null && (
        <PageLoupeModal
          pdfDoc={pdfDoc}
          pageNumber={inspectedPage}
          pageCount={pageCount}
          partNumber={pageToPart.get(inspectedPage) ?? 1}
          hasCutBefore={cutAfterPages.has(inspectedPage - 1)}
          hasCutAfter={cutAfterPages.has(inspectedPage)}
          onChangePage={setInspectedPage}
          onToggleCut={toggleCut}
          onClose={() => setInspectedPage(null)}
        />
      )}

      {/* Top Split Studio Bar */}
      <div className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C7] bg-[#FBF9F4]/95 px-4 py-2 backdrop-blur-xs dark:border-[#2A2723] dark:bg-[#171614]/95">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#181715] dark:text-[#F2EDE4]">
            <Scissors className="h-3.5 w-3.5 text-[#E04826] dark:text-[#F25C3B]" />
            {cutAfterPages.size} CUT{cutAfterPages.size === 1 ? '' : 'S'} → {segments.length}{' '}
            PDF{segments.length === 1 ? '' : 'S'}
          </span>

          <span className="hidden items-center gap-1 rounded-full border border-[#1D6F52]/25 bg-[#1D6F52]/8 px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#1D6F52] sm:inline-flex dark:border-[#6EE7B7]/25 dark:bg-[#6EE7B7]/10 dark:text-[#6EE7B7]">
            <Sparkles className="h-3 w-3" />
            LOSSLESS · PRISTINE QUALITY
          </span>
        </div>

        <div className="relative flex items-center gap-1.5">
          {/* Auto-Detect COA Trigger & Popover */}
          <div className="relative">
            <button
              type="button"
              disabled={pageCount <= 1 || isScanning}
              onClick={() => setShowAutoPopover((prev) => !prev)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                showAutoPopover
                  ? 'border-[#E04826] bg-[#E04826] text-white dark:border-[#F25C3B] dark:bg-[#F25C3B]'
                  : 'border-[#181715] bg-[#181715] text-[#FBF9F4] hover:bg-[#2E2B27] dark:border-[#F2EDE4] dark:bg-[#F2EDE4] dark:text-[#151412] dark:hover:bg-[#E2DDD4]'
              }`}
            >
              {isScanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ScanSearch className="h-3.5 w-3.5" />
              )}
              <span>Auto-Detect (COA)</span>
            </button>

            {showAutoPopover && (
              <>
                <div
                  aria-hidden="true"
                  onClick={() => setShowAutoPopover(false)}
                  className="fixed inset-0 z-30"
                />
                <div className="absolute top-9 right-0 z-40 w-80 rounded-xl border border-[#CFC6B4] bg-[#FBF9F4] p-4 shadow-xl dark:border-[#322E29] dark:bg-[#191816]">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181715] dark:text-[#F2EDE4]">
                    Auto-Detect COA Cuts
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAutoPopover(false)}
                    className="rounded p-0.5 text-[#7A7265] hover:bg-[#EFE9DC] dark:text-[#9A9184] dark:hover:bg-[#26231F]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#6E665A] dark:text-[#9A9184]">
                      Page Number Location
                    </label>
                    <select
                      value={scanZone}
                      onChange={(e) => setScanZone(e.target.value as CoaScanZone)}
                      className="w-full rounded-md border border-[#D8D0C0] bg-white px-2.5 py-1.5 text-xs text-[#181715] focus:border-[#E04826] focus:outline-none dark:border-[#322E29] dark:bg-[#121110] dark:text-[#F2EDE4]"
                    >
                      <option value="top-bottom">Top &amp; Bottom Strips (Recommended)</option>
                      <option value="top-right">Top-Right Corner Only (Faster)</option>
                      <option value="bottom-right">Bottom-Right Corner Only (Faster)</option>
                      <option value="top-only">Full Top Strip Only</option>
                      <option value="bottom-only">Full Bottom Strip Only</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#6E665A] dark:text-[#9A9184]">
                      Split Rule
                    </label>
                    <select
                      value={detectionRule}
                      onChange={(e) => setDetectionRule(e.target.value as CoaDetectionRule)}
                      className="w-full rounded-md border border-[#D8D0C0] bg-white px-2.5 py-1.5 text-xs text-[#181715] focus:border-[#E04826] focus:outline-none dark:border-[#322E29] dark:bg-[#121110] dark:text-[#F2EDE4]"
                    >
                      <option value="page-numbering">Page X of Y (1 of 2, 1/3, etc.)</option>
                      <option value="page-numbering-plus-coa-header">
                        Page X of Y + &quot;Certificate of Analysis&quot; Header
                      </option>
                    </select>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#E5DEC9] bg-[#F5F1E8]/70 p-2.5 dark:border-[#2A2723] dark:bg-[#151412]">
                    <input
                      type="checkbox"
                      checked={autoNameByBatch}
                      onChange={(e) => setAutoNameByBatch(e.target.checked)}
                      className="mt-0.5 accent-[#E04826]"
                    />
                    <span className="leading-snug text-[#3A352E] dark:text-[#D5CEC2]">
                      <strong>Auto-name by Batch / Lot #</strong>
                      <span className="block text-[11px] text-[#7A7265] dark:text-[#8E8578]">
                        Reads Page 1 header of each COA to name files in the ZIP
                      </span>
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleRunAutoDetect()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E04826] px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#C93C1D] dark:bg-[#F25C3B] dark:hover:bg-[#E04826]"
                  >
                    <ScanSearch className="h-3.5 w-3.5" />
                    <span>Run Local Auto-Detect</span>
                  </button>

                  <p className="text-center font-mono text-[10px] text-[#7A7265] dark:text-[#8E8578]">
                    100% browser-local OCR · Zero uploads
                  </p>
                </div>
              </div>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={pageCount <= 1 || isScanning}
            onClick={handleCutEveryPage}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2.5 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#181715] disabled:opacity-40 dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F2EDE4]"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>Cut Every Page</span>
          </button>

          <button
            type="button"
            disabled={(cutAfterPages.size === 0 && !scanSummary) || isScanning}
            onClick={handleClearCuts}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2.5 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#E04826] hover:text-[#E04826] disabled:opacity-40 dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F25C3B] dark:hover:text-[#F25C3B]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Clear Cuts</span>
          </button>
        </div>
      </div>

      {/* Live Auto-Detect Progress Bar */}
      {isScanning && scanProgress && (
        <div className="border-b border-[#DDD6C7] bg-[#F5F1E8] px-4 py-2 dark:border-[#2A2723] dark:bg-[#151412]">
          <div className="flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[#181715] dark:text-[#F2EDE4]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E04826]" />
              <span>
                {scanProgress.phase === 'init-ocr'
                  ? 'Loading local OCR engine (first run only)…'
                  : scanProgress.phase === 'naming-coas'
                    ? `Extracting Batch/Lot names (${scanProgress.current}/${scanProgress.total})…`
                    : `Scanning page ${scanProgress.current} / ${scanProgress.total} · ${scanProgress.detectedSoFar} COA${scanProgress.detectedSoFar === 1 ? '' : 's'} found`}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCancelScan}
              className="rounded border border-[#CFC6B4] bg-[#FBF9F4] px-2 py-0.5 font-mono text-[10px] font-medium text-[#4C473F] hover:border-[#E04826] hover:text-[#E04826] dark:border-[#322E29] dark:bg-[#1E1C1A] dark:text-[#C5BCB0]"
            >
              Cancel
            </button>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E3DCCE] dark:bg-[#2A2723]">
            <div
              className="h-full bg-[#E04826] transition-all duration-200 dark:bg-[#F25C3B]"
              style={{
                width: `${Math.max(
                  4,
                  Math.round((scanProgress.current / Math.max(1, scanProgress.total)) * 100),
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Post-Scan Summary & Quick Flagged-Page Review Bar */}
      {!isScanning && scanSummary && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C7] bg-[#F5F1E8] px-4 py-1.5 text-xs dark:border-[#2A2723] dark:bg-[#151412]">
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#3A352E] dark:text-[#D5CEC2]">
            <Check className="h-3.5 w-3.5 text-[#1D6F52] dark:text-[#6EE7B7]" />
            <span>
              <strong>{scanSummary.coaCount}</strong> COA{scanSummary.coaCount === 1 ? '' : 's'} detected
              {scanSummary.ocrPages > 0
                ? ` · Local OCR on ${scanSummary.ocrPages} scanned pg${scanSummary.ocrPages === 1 ? '' : 's'}`
                : ' · Native PDF text layer'}
            </span>
          </div>

          {flaggedPages.length > 0 ? (
            <button
              type="button"
              onClick={handleJumpNextFlagged}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D97706]/40 bg-[#D97706]/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#B45309] hover:bg-[#D97706]/20 dark:border-[#F59E0B]/40 dark:bg-[#F59E0B]/15 dark:text-[#FBBF24]"
            >
              <AlertTriangle className="h-3 w-3" />
              <span>
                {flaggedPages.length} page{flaggedPages.length === 1 ? '' : 's'} to check · Inspect Next
              </span>
            </button>
          ) : (
            <span className="font-mono text-[10px] font-medium text-[#1D6F52] dark:text-[#6EE7B7]">
              All page sequences verified
            </span>
          )}
        </div>
      )}

      {/* Main Split Workspace: Left Ordered Pages with Scissors + Right Downloads Sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Ordered Pages & Scissor Cut Mat */}
        <div className="drafting-mat flex-1 overflow-auto p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DDD6C7] bg-[#FBF9F4]/90 px-3.5 py-2 text-xs text-[#5C564C] dark:border-[#2A2723] dark:bg-[#191816]/90 dark:text-[#A89F91]">
            <span>
              Click any <strong>page</strong> to zoom in and inspect it, or click a{' '}
              <strong>scissor icon</strong> between pages to place or remove a cut.
            </span>
            <span className="font-mono text-[10px] text-[#8E8578]">
              {pageCount} TOTAL SHEET{pageCount === 1 ? '' : 'S'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-y-6">
            {pages.map((pageNumber, idx) => {
              const partNumber = pageToPart.get(pageNumber) ?? 1;
              const isLast = idx === pages.length - 1;
              const hasCutAfter = cutAfterPages.has(pageNumber);

              return (
                <Fragment key={`${document.revision}-${pageNumber}`}>
                  <SplitPageTile
                    pdfDoc={pdfDoc}
                    pageNumber={pageNumber}
                    partNumber={partNumber}
                    revision={document.revision}
                    annotation={annotations[pageNumber]}
                    onInspect={setInspectedPage}
                  />

                  {/* Interactive Scissor Cut Button between adjacent pages */}
                  {!isLast && (
                    <div className="relative flex h-[212px] w-11 shrink-0 flex-col items-center justify-center">
                      {/* Vertical perforation line */}
                      <div
                        className={`pointer-events-none absolute inset-y-2 left-1/2 -translate-x-1/2 border-l-2 border-dashed transition-colors ${
                          hasCutAfter
                            ? 'border-[#E04826] dark:border-[#F25C3B]'
                            : 'border-[#CFC6B4]/75 dark:border-[#36322C]'
                        }`}
                      />

                      <button
                        type="button"
                        onClick={() => toggleCut(pageNumber)}
                        title={
                          hasCutAfter
                            ? `Remove cut between page ${pageNumber} and ${pageNumber + 1}`
                            : `Cut between page ${pageNumber} and ${pageNumber + 1}`
                        }
                        aria-pressed={hasCutAfter}
                        className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-xs transition-all ${
                          hasCutAfter
                            ? 'scale-110 border-[#E04826] bg-[#E04826] text-white shadow-md dark:border-[#F25C3B] dark:bg-[#F25C3B]'
                            : 'border-[#CFC6B4] bg-[#FBF9F4] text-[#6E665A] hover:scale-110 hover:border-[#E04826] hover:bg-[#E04826] hover:text-white dark:border-[#3A352E] dark:bg-[#1D1B18] dark:text-[#A89F91] dark:hover:border-[#F25C3B] dark:hover:bg-[#F25C3B] dark:hover:text-white'
                        }`}
                      >
                        <Scissors className="h-3.5 w-3.5" />
                      </button>

                      {hasCutAfter && (
                        <span className="relative z-10 mt-1.5 rounded bg-[#E04826] px-1 py-0.5 font-mono text-[9px] font-bold tracking-wider text-white dark:bg-[#F25C3B]">
                          CUT
                        </span>
                      )}
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
        </div>

        {/* Right Sidebar: Individual Split PDF Downloads + Download All ZIP */}
        <aside className="flex w-76 shrink-0 flex-col border-l border-[#DDD6C7] bg-[#F7F3EA] dark:border-[#2A2723] dark:bg-[#151412]">
          <div className="flex items-center justify-between border-b border-[#DDD6C7] px-4 py-3 dark:border-[#2A2723]">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5C564C] dark:text-[#A89F91]">
              Split Output ({segments.length})
            </span>
            <span className="font-mono text-[10px] text-[#1D6F52] dark:text-[#6EE7B7]">
              ORIGINAL DPI
            </span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {segments.map((seg) => {
              const badgeClass =
                PART_BADGE_COLORS[(seg.partNumber - 1) % PART_BADGE_COLORS.length];
              const isBusyThis = downloadingPart === seg.partNumber;
              return (
                <div
                  key={`${seg.partNumber}-${seg.startPage}-${seg.endPage}`}
                  className="rounded-lg border border-[#DDD6C7] bg-[#FBF9F4] p-3 transition-colors hover:border-[#B9AE9A] dark:border-[#2A2723] dark:bg-[#1B1917] dark:hover:border-[#443F38]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badgeClass}`}
                    >
                      PART {String(seg.partNumber).padStart(2, '0')}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-[#4C473F] dark:text-[#C5BCB0]">
                      {seg.startPage === seg.endPage
                        ? `Page ${seg.startPage}`
                        : `Pages ${seg.startPage}–${seg.endPage}`}{' '}
                      <span className="text-[#8E8578]">
                        ({seg.pageCount} {seg.pageCount === 1 ? 'pg' : 'pgs'})
                      </span>
                    </span>
                  </div>

                  <div className="mt-2 flex items-center rounded border border-[#E5DEC9] bg-white px-2 py-1 focus-within:border-[#E04826] dark:border-[#2E2A25] dark:bg-[#121110]">
                    <input
                      type="text"
                      value={(customNamesByStartPage[seg.startPage] ?? seg.fileName).replace(
                        /\.pdf$/i,
                        '',
                      )}
                      onChange={(e) => handleRenameSegment(seg.startPage, e.target.value)}
                      aria-label={`Filename for part ${seg.partNumber}`}
                      className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-[#2A2723] focus:outline-none dark:text-[#E6E0D6]"
                    />
                    <span className="ml-1 shrink-0 font-mono text-[10px] text-[#8E8578]">
                      .pdf
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={isBusyThis || isZipping}
                    onClick={() => void handleDownloadSegment(seg)}
                    className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-[#181715] bg-[#FBF9F4] py-1.5 text-xs font-semibold text-[#181715] transition-colors hover:bg-[#181715] hover:text-[#FBF9F4] disabled:opacity-40 dark:border-[#F2EDE4] dark:bg-[#151412] dark:text-[#F2EDE4] dark:hover:bg-[#F2EDE4] dark:hover:text-[#151412]"
                  >
                    {isBusyThis ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>Download PDF</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Sticky Download All as ZIP Footer */}
          <div className="border-t border-[#DDD6C7] bg-[#FBF9F4] p-3.5 dark:border-[#2A2723] dark:bg-[#171614]">
            <button
              type="button"
              disabled={isZipping || downloadingPart !== null || segments.length === 0}
              onClick={() => void handleDownloadAllZip()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#E04826] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C93C1D] disabled:opacity-40 dark:bg-[#F25C3B] dark:hover:bg-[#E04826]"
            >
              {isZipping ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    Zipping {zipProgress ? `${zipProgress.done}/${zipProgress.total}` : '…'}
                  </span>
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4" />
                  <span>
                    Download All as ZIP ({segments.length} PDF{segments.length === 1 ? '' : 's'})
                  </span>
                </>
              )}
            </button>
            <p className="mt-2 flex items-center justify-center gap-1 font-mono text-[10px] text-[#7A7265] dark:text-[#8E8578]">
              <Check className="h-3 w-3 text-[#1D6F52] dark:text-[#6EE7B7]" />
              Opens natively in Windows Explorer
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
