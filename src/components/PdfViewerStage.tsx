import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FilePenLine,
  FilePlus2,
  Maximize2,
  Redo2,
  RotateCw,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderPdfPage, type PdfJsDocument } from '../services/pdfEngine';
import type {
  PdfAnnotation,
  StudioTool,
  ToolStyleSettings,
} from '../types/annotations';
import { AnnotationLayer } from './AnnotationLayer';

interface PdfPageCanvasProps {
  pdfDoc: PdfJsDocument;
  pageNumber: number;
  scale: number;
  revision: number;
  isActive: boolean;
  activeTool: StudioTool;
  toolSettings: ToolStyleSettings;
  pageAnnotations: PdfAnnotation[];
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (annotation: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>, commitHistory?: boolean) => void;
  onBecomeVisible: (pageNumber: number) => void;
  registerRef: (pageNumber: number, el: HTMLDivElement | null) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  scale,
  revision,
  isActive,
  activeTool,
  toolSettings,
  pageAnnotations,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onBecomeVisible,
  registerRef,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 3);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    registerRef(pageNumber, wrapperRef.current);
    return () => registerRef(pageNumber, null);
  }, [pageNumber, registerRef]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const renderObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setShouldRender(true);
        }
      },
      { rootMargin: '450px' },
    );

    const activeObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onBecomeVisible(pageNumber);
        }
      },
      { threshold: 0.55 },
    );

    renderObserver.observe(el);
    activeObserver.observe(el);
    return () => {
      renderObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [pageNumber, onBecomeVisible]);

  useEffect(() => {
    if (!shouldRender || !canvasRef.current) return;

    const render = renderPdfPage(pdfDoc, pageNumber, canvasRef.current, scale);
    render.promise
      .then((size) => {
        if (size.width > 0 && size.height > 0) {
          setDimensions(size);
        }
      })
      .catch(() => {
        // Ignore cancellation when zooming quickly
      });

    return () => render.cancel();
  }, [pdfDoc, pageNumber, scale, revision, shouldRender]);

  return (
    <div ref={wrapperRef} className="flex flex-col items-center gap-2">
      <div
        className={`relative overflow-hidden rounded-sm border bg-white transition-shadow ${
          isActive
            ? 'border-[#181715]/30 shadow-[0_14px_38px_-14px_rgba(24,23,21,0.32)] dark:border-[#F2EDE4]/25 dark:shadow-[0_18px_48px_-14px_rgba(0,0,0,0.85)]'
            : 'border-[#D8D0C0] shadow-md dark:border-[#2E2A25]'
        }`}
      >
        <canvas ref={canvasRef} className="block min-h-[240px] min-w-[180px]" />

        <AnnotationLayer
          pageNumber={pageNumber}
          width={dimensions.width}
          height={dimensions.height}
          scale={scale}
          activeTool={activeTool}
          toolSettings={toolSettings}
          annotations={pageAnnotations}
          selectedId={selectedAnnotationId}
          onSelect={onSelectAnnotation}
          onAddAnnotation={onAddAnnotation}
          onUpdateAnnotation={onUpdateAnnotation}
        />
      </div>

      <span className="font-mono text-[11px] text-[#7A7265] dark:text-[#8E8578]">
        SHEET {String(pageNumber).padStart(2, '0')}
        {pageAnnotations.length > 0 && (
          <span className="ml-2 text-[#E04826] dark:text-[#F25C3B]">
            · {pageAnnotations.length} EDIT{pageAnnotations.length === 1 ? '' : 'S'}
          </span>
        )}
      </span>
    </div>
  );
}

interface PdfViewerStageProps {
  pdfDoc: PdfJsDocument;
  pageCount: number;
  activePage: number;
  zoom: number;
  revision: number;
  isBusy: boolean;
  activeTool: StudioTool;
  toolSettings: ToolStyleSettings;
  annotations: PdfAnnotation[];
  selectedAnnotationId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (annotation: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>, commitHistory?: boolean) => void;
  onActivePageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onRotateActivePage: () => void;
  onDeleteActivePage: () => void;
  onMergePdfClick: () => void;
  onSwitchToDocumentMode: () => void;
  onExportPdf: () => void;
  scrollRequest: { page: number; nonce: number } | null;
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function PdfViewerStage({
  pdfDoc,
  pageCount,
  activePage,
  zoom,
  revision,
  isBusy,
  activeTool,
  toolSettings,
  annotations,
  selectedAnnotationId,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onActivePageChange,
  onZoomChange,
  onRotateActivePage,
  onDeleteActivePage,
  onMergePdfClick,
  onSwitchToDocumentMode,
  onExportPdf,
  scrollRequest,
}: PdfViewerStageProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const registerRef = (pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefs.current.set(pageNumber, el);
    } else {
      pageRefs.current.delete(pageNumber);
    }
  };

  useEffect(() => {
    if (!scrollRequest) return;
    const target = pageRefs.current.get(scrollRequest.page);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollRequest]);

  const jumpToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    onActivePageChange(clamped);
    const target = pageRefs.current.get(clamped);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleZoomOut = () => {
    const lower = [...ZOOM_STEPS].reverse().find((s) => s < zoom - 0.01);
    onZoomChange(lower ?? ZOOM_STEPS[0]);
  };

  const handleZoomIn = () => {
    const higher = ZOOM_STEPS.find((s) => s > zoom + 0.01);
    onZoomChange(higher ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  };

  const handleFitWidth = async () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    try {
      const page = await pdfDoc.getPage(activePage);
      const unscaled = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(container.clientWidth - 72, 280);
      const fitted = Math.max(
        0.5,
        Math.min(2.2, Number((availableWidth / unscaled.width).toFixed(2))),
      );
      onZoomChange(fitted);
    } catch {
      onZoomChange(1);
    }
  };

  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Floating Studio Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C7] bg-[#FBF9F4]/90 px-4 py-2 backdrop-blur-xs dark:border-[#2A2723] dark:bg-[#171614]/90">
        {/* Left: Page Stepper + Undo/Redo */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={activePage <= 1}
              onClick={() => jumpToPage(activePage - 1)}
              aria-label="Previous page"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#DDD6C7] text-[#4C473F] transition-colors hover:border-[#181715] disabled:opacity-35 dark:border-[#2E2A26] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[66px] text-center font-mono text-xs text-[#181715] dark:text-[#F2EDE4]">
              {activePage} <span className="text-[#8E8578]">/ {pageCount}</span>
            </span>
            <button
              type="button"
              disabled={activePage >= pageCount}
              onClick={() => jumpToPage(activePage + 1)}
              aria-label="Next page"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#DDD6C7] text-[#4C473F] transition-colors hover:border-[#181715] disabled:opacity-35 dark:border-[#2E2A26] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 border-l border-[#DDD6C7] pl-2 dark:border-[#2A2723]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Undo (Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#DDD6C7] text-[#4C473F] transition-colors hover:border-[#181715] disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#2E2A26] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Redo (Ctrl+Y)"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#DDD6C7] text-[#4C473F] transition-colors hover:border-[#181715] disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#2E2A26] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Center: Zoom Controls */}
        <div className="flex items-center gap-1 rounded-full border border-[#DDD6C7] bg-[#F2ECE0] px-1.5 py-0.5 dark:border-[#2C2925] dark:bg-[#11100F]">
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={zoom <= ZOOM_STEPS[0]}
            title="Zoom out"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[#4C473F] transition-colors hover:bg-[#E5DEC9] disabled:opacity-35 dark:text-[#BDB4A6] dark:hover:bg-[#24211D]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] font-medium text-[#181715] dark:text-[#F2EDE4]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
            title="Zoom in"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[#4C473F] transition-colors hover:bg-[#E5DEC9] disabled:opacity-35 dark:text-[#BDB4A6] dark:hover:bg-[#24211D]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleFitWidth()}
            title="Fit page width"
            className="ml-0.5 flex h-6 items-center gap-1 rounded-full px-2 font-mono text-[10px] font-medium text-[#5C564C] transition-colors hover:bg-[#E5DEC9] hover:text-[#181715] dark:text-[#A89F91] dark:hover:bg-[#24211D] dark:hover:text-[#F2EDE4]"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">FIT</span>
          </button>
        </div>

        {/* Right: Page Actions & Export */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onRotateActivePage}
            title="Rotate current page 90° clockwise"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#181715] disabled:opacity-40 dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F2EDE4]"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Rotate</span>
          </button>

          <button
            type="button"
            disabled={isBusy || pageCount <= 1}
            onClick={onDeleteActivePage}
            title={pageCount <= 1 ? 'Cannot delete the only page' : 'Delete current page'}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#E04826] hover:text-[#E04826] disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F25C3B] dark:hover:text-[#F25C3B]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onMergePdfClick}
            title="Append another PDF to this document"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#181715] disabled:opacity-40 dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F2EDE4]"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Merge</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onSwitchToDocumentMode}
            title="Unpack PDF into Word-style editable document mode"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E04826]/40 bg-[#E04826]/8 px-2.5 text-xs font-semibold text-[#B42F13] transition-colors hover:bg-[#E04826] hover:text-white disabled:opacity-40 dark:border-[#F25C3B]/45 dark:bg-[#F25C3B]/12 dark:text-[#FFB4A2] dark:hover:bg-[#F25C3B] dark:hover:text-white"
          >
            <FilePenLine className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Edit Like Word</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onExportPdf}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#181715] px-3 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#E04826] disabled:opacity-40 dark:bg-[#F2EDE4] dark:text-[#151412] dark:hover:bg-[#F25C3B] dark:hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              Export PDF{annotations.length > 0 ? ` (${annotations.length})` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Scrollable Multi-Page Drafting Mat */}
      <div
        ref={scrollContainerRef}
        className="drafting-mat flex-1 overflow-auto px-6 py-8"
      >
        <div className="mx-auto flex flex-col items-center gap-8">
          {pages.map((pageNumber) => (
            <PdfPageCanvas
              key={`${revision}-${pageNumber}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNumber}
              scale={zoom}
              revision={revision}
              isActive={activePage === pageNumber}
              activeTool={activeTool}
              toolSettings={toolSettings}
              pageAnnotations={annotations.filter((a) => a.pageNumber === pageNumber)}
              selectedAnnotationId={selectedAnnotationId}
              onSelectAnnotation={onSelectAnnotation}
              onAddAnnotation={onAddAnnotation}
              onUpdateAnnotation={onUpdateAnnotation}
              onBecomeVisible={onActivePageChange}
              registerRef={registerRef}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
