import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Coffee,
  Eraser,
  FilePlus2,
  Highlighter,
  ImagePlus,
  Layers,
  Loader2,
  MousePointer2,
  PenTool,
  Square,
  Type,
} from 'lucide-react';
import {
  deletePageInPdf,
  downloadPdfBytes,
  flattenAnnotationsToPdf,
  loadPdfJsDocument,
  mergePdfIntoDocument,
  reorderPagesInPdf,
  rotatePageInPdf,
  type PdfJsDocument,
} from '../services/pdfEngine';
import {
  DEFAULT_TOOL_SETTINGS,
  type ImageAnnotation,
  type PdfAnnotation,
  type StudioTool,
  type ToolStyleSettings,
} from '../types/annotations';
import type { LoadedDocument, WorkspaceMode } from '../types/document';
import { formatFileSize, validateLocalFile } from '../utils/fileValidation';
import { DocumentReflowEditor } from './DocumentReflowEditor';
import { DropZone } from './DropZone';
import { PageThumbnail } from './PageThumbnail';
import { PdfSplitStudio } from './PdfSplitStudio';
import { PdfViewerStage } from './PdfViewerStage';
import { PropertiesPanel } from './PropertiesPanel';

interface EditorShellProps {
  mode: WorkspaceMode;
  document: LoadedDocument | null;
  error: string | null;
  onFileSelected: (file: File) => void;
  onOpenFileClick: () => void;
  onClearDocument: () => void;
  onUpdateDocumentBytes: (nextBytes: Uint8Array) => void;
  onConvertToCanvasPdf: (pdfBytes: Uint8Array) => void;
}

const STUDIO_TOOLS: Array<{ id: StudioTool; label: string; icon: typeof MousePointer2 }> = [
  { id: 'select', label: 'Select & Move (V)', icon: MousePointer2 },
  { id: 'text', label: 'Add Text (T)', icon: Type },
  { id: 'whiteout', label: 'Whiteout Patch (W)', icon: Eraser },
  { id: 'draw', label: 'Freehand Draw & Sign (D)', icon: PenTool },
  { id: 'highlight', label: 'Highlight (H)', icon: Highlighter },
  { id: 'rect', label: 'Rectangle Box (R)', icon: Square },
  { id: 'image', label: 'Stamp Image (I)', icon: ImagePlus },
];

interface HistoryState {
  past: PdfAnnotation[][];
  present: PdfAnnotation[];
  future: PdfAnnotation[][];
}

const EMPTY_HISTORY: HistoryState = { past: [], present: [], future: [] };

export function EditorShell({
  mode,
  document,
  error,
  onFileSelected,
  onOpenFileClick,
  onClearDocument,
  onUpdateDocumentBytes,
  onConvertToCanvasPdf,
}: EditorShellProps) {
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [scrollRequest, setScrollRequest] = useState<{ page: number; nonce: number } | null>(null);
  const [pdfEditView, setPdfEditView] = useState<'canvas' | 'document'>('canvas');

  // Phase 3 Interactive Editing State
  const [activeTool, setActiveTool] = useState<StudioTool>('select');
  const [toolSettings, setToolSettings] = useState<ToolStyleSettings>(DEFAULT_TOOL_SETTINGS);
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const isPdfDocument = document?.kind === 'pdf';
  const showSplitStudio = Boolean(document) && isPdfDocument && mode === 'split-pdf';
  const showDocumentReflow =
    Boolean(document) &&
    !showSplitStudio &&
    (mode === 'pdf-to-word' ||
      mode === 'word-to-pdf' ||
      (isPdfDocument && pdfEditView === 'document'));
  const showCanvasChrome = isPdfDocument && !showDocumentReflow && !showSplitStudio;
  const annotations = history.present;
  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnotationId) ?? null;

  // Reset annotations and view when switching to a brand-new document
  useEffect(() => {
    setHistory(EMPTY_HISTORY);
    setSelectedAnnotationId(null);
    setActiveTool('select');
    setPdfEditView('canvas');
  }, [document?.id]);

  // Load or reload PDF.js proxy whenever the PDF document or revision changes
  useEffect(() => {
    if (!document || document.kind !== 'pdf') {
      setPdfDoc(null);
      setPageCount(0);
      setActivePage(1);
      setLocalError(null);
      return;
    }

    let cancelled = false;
    let destroyLoaded: (() => Promise<void>) | null = null;
    setIsLoadingPdf(true);
    setLocalError(null);

    loadPdfJsDocument(document.bytes)
      .then(({ doc, destroy }) => {
        if (cancelled) {
          void destroy();
          return;
        }
        destroyLoaded = destroy;
        setPdfDoc(doc);
        setPageCount(doc.numPages);
        setActivePage((prev) => Math.max(1, Math.min(prev, doc.numPages)));
      })
      .catch((err) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : 'Failed to render PDF.';
          setLocalError(`Could not parse PDF: ${message}`);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPdf(false);
      });

    return () => {
      cancelled = true;
      if (destroyLoaded) {
        void destroyLoaded();
      }
    };
  }, [document?.id, document?.revision, document?.kind]);

  // Clear transient status toast (keep export/download notices visible slightly longer for tip link)
  useEffect(() => {
    if (!statusNotice) return;
    const isExportToast = /downloaded|exported/i.test(statusNotice);
    const timer = window.setTimeout(() => setStatusNotice(null), isExportToast ? 6500 : 3500);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  // History Helpers
  const commitAnnotations = useCallback((nextPresent: PdfAnnotation[]) => {
    setHistory((prev) => ({
      past: [...prev.past.slice(-49), prev.present],
      present: nextPresent,
      future: [],
    }));
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future],
      };
    });
    setSelectedAnnotationId(null);
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: prev.future.slice(1),
      };
    });
    setSelectedAnnotationId(null);
  }, []);

  const handleAddAnnotation = useCallback(
    (ann: PdfAnnotation) => {
      commitAnnotations([...history.present, ann]);
    },
    [commitAnnotations, history.present],
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>, commitHistory = true) => {
      setHistory((prev) => {
        const updated = prev.present.map((item) =>
          item.id === id ? ({ ...item, ...patch } as PdfAnnotation) : item,
        );
        if (!commitHistory) {
          return { ...prev, present: updated };
        }
        return {
          past: [...prev.past.slice(-49), prev.present],
          present: updated,
          future: [],
        };
      });
    },
    [],
  );

  const handleDeleteSelected = useCallback(() => {
    if (!selectedAnnotationId) return;
    commitAnnotations(history.present.filter((a) => a.id !== selectedAnnotationId));
    setSelectedAnnotationId(null);
  }, [commitAnnotations, history.present, selectedAnnotationId]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Delete, Escape)
  useEffect(() => {
    if (!isPdfDocument) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isEditingField) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedAnnotationId(null);
        setActiveTool('select');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPdfDocument, handleUndo, handleRedo, handleDeleteSelected, selectedAnnotationId]);

  // Flatten pending overlays into bytes before any structural page mutation
  const ensureFlattenedBytes = async (): Promise<Uint8Array> => {
    if (!document) throw new Error('No document loaded.');
    if (annotations.length === 0) return document.bytes;
    const flattened = await flattenAnnotationsToPdf(document.bytes, annotations);
    setHistory(EMPTY_HISTORY);
    setSelectedAnnotationId(null);
    return flattened;
  };

  const handleSelectThumbnail = (pageNumber: number) => {
    setActivePage(pageNumber);
    setScrollRequest({ page: pageNumber, nonce: Date.now() });
  };

  const handleRotatePage = async (pageIndex: number) => {
    if (!document || document.kind !== 'pdf' || isMutating) return;
    setIsMutating(true);
    setLocalError(null);
    try {
      const base = await ensureFlattenedBytes();
      const updated = await rotatePageInPdf(base, pageIndex, 90);
      onUpdateDocumentBytes(updated);
      setStatusNotice(`Rotated page ${pageIndex + 1} by 90°.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to rotate page.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleDeletePage = async (pageIndex: number) => {
    if (!document || document.kind !== 'pdf' || isMutating) return;
    setIsMutating(true);
    setLocalError(null);
    try {
      const base = await ensureFlattenedBytes();
      const updated = await deletePageInPdf(base, pageIndex);
      onUpdateDocumentBytes(updated);
      setStatusNotice(`Deleted page ${pageIndex + 1}.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to delete page.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleReorderPages = async (fromIndex: number, toIndex: number) => {
    if (!document || document.kind !== 'pdf' || isMutating || fromIndex === toIndex) return;
    setIsMutating(true);
    setLocalError(null);
    try {
      const base = await ensureFlattenedBytes();
      const updated = await reorderPagesInPdf(base, fromIndex, toIndex);
      onUpdateDocumentBytes(updated);
      setActivePage(toIndex + 1);
      setStatusNotice(`Moved page ${fromIndex + 1} to position ${toIndex + 1}.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to reorder pages.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleMergeInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !document || document.kind !== 'pdf') return;

    setIsMutating(true);
    setLocalError(null);
    try {
      const validation = await validateLocalFile(file, ['pdf']);
      if (!validation.ok) {
        setLocalError(validation.error);
        return;
      }
      const base = await ensureFlattenedBytes();
      const { bytes: merged, addedPages } = await mergePdfIntoDocument(
        base,
        new Uint8Array(validation.buffer),
      );
      onUpdateDocumentBytes(merged);
      setStatusNotice(
        `Merged ${addedPages} page${addedPages === 1 ? '' : 's'} from "${file.name}".`,
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to merge PDF.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleImageStampInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !isPdfDocument) return;

    const mime = file.type;
    if (mime !== 'image/png' && mime !== 'image/jpeg') {
      setLocalError('Please choose a PNG or JPEG image to stamp onto the PDF.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || 300, h: img.naturalHeight || 150 });
        img.onerror = () => resolve({ w: 300, h: 150 });
        img.src = dataUrl;
      });

      const normWidth = 0.28;
      const aspect = dims.h / Math.max(dims.w, 1);
      const normHeight = Math.min(0.45, Math.max(0.06, normWidth * aspect * 0.78));

      const stamped: ImageAnnotation = {
        id: crypto.randomUUID(),
        pageNumber: activePage,
        type: 'image',
        x: 0.36,
        y: 0.35,
        width: normWidth,
        height: normHeight,
        dataUrl,
        mimeType: mime,
        bytes,
      };

      commitAnnotations([...annotations, stamped]);
      setSelectedAnnotationId(stamped.id);
      setActiveTool('select');
      setStatusNotice(`Stamped "${file.name}" on sheet ${activePage}. Drag or resize to position.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to stamp image.');
    }
  };

  const handleExportPdf = async () => {
    if (!document || document.kind !== 'pdf' || isMutating) return;
    setIsMutating(true);
    setLocalError(null);
    try {
      const finalBytes =
        annotations.length > 0
          ? await flattenAnnotationsToPdf(document.bytes, annotations)
          : document.bytes;
      downloadPdfBytes(finalBytes, document.name);
      setStatusNotice(
        annotations.length > 0
          ? `Flattened ${annotations.length} edit${annotations.length === 1 ? '' : 's'} & exported PDF.`
          : 'Exported edited PDF locally.',
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to export PDF.');
    } finally {
      setIsMutating(false);
    }
  };

  const combinedError = localError ?? error;
  const pageAnnotationCount = annotations.filter((a) => a.pageNumber === activePage).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <input
        ref={mergeInputRef}
        type="file"
        accept=".pdf"
        onChange={(e) => void handleMergeInputChange(e)}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        onChange={(e) => void handleImageStampInput(e)}
        className="hidden"
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Vertical Studio Tool Rail (hidden in Document Mode & Split Studio) */}
        {!showDocumentReflow && !showSplitStudio && (
          <aside
            aria-label="Studio tools"
            className="hidden w-13 shrink-0 flex-col items-center gap-1.5 border-r border-[#DDD6C7] bg-[#FBF9F4] py-3 sm:flex dark:border-[#2A2723] dark:bg-[#171614]"
          >
            {STUDIO_TOOLS.map(({ id, label, icon: Icon }) => {
              const isSelected = activeTool === id && showCanvasChrome;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!showCanvasChrome}
                  title={showCanvasChrome ? label : `${label} — open a PDF first`}
                  onClick={() => {
                    setActiveTool(id);
                    if (id === 'image') {
                      imageInputRef.current?.click();
                    }
                  }}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-[#E04826] text-white shadow-xs dark:bg-[#F25C3B]'
                      : 'text-[#7A7265] enabled:hover:bg-[#EFE9DC] enabled:hover:text-[#181715] disabled:cursor-not-allowed disabled:opacity-40 dark:text-[#8E8578] dark:enabled:hover:bg-[#25221E] dark:enabled:hover:text-[#F2EDE4]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </aside>
        )}

        {/* Sheet Index Drawer (Live PDF Thumbnails with Drag-to-Reorder) */}
        {showCanvasChrome && (
          <aside className="hidden w-52 shrink-0 flex-col border-r border-[#DDD6C7] bg-[#F7F3EA] md:flex dark:border-[#2A2723] dark:bg-[#151412]">
            <div className="flex items-center justify-between border-b border-[#DDD6C7] px-3.5 py-2.5 dark:border-[#2A2723]">
              <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#5C564C] dark:text-[#A89F91]">
                <Layers className="h-3.5 w-3.5 text-[#E04826] dark:text-[#F25C3B]" />
                Sheets ({pageCount})
              </span>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => mergeInputRef.current?.click()}
                title="Merge another PDF"
                className="flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5C564C] transition-colors hover:bg-[#E7E0D1] hover:text-[#181715] disabled:opacity-40 dark:text-[#A89F91] dark:hover:bg-[#25221E] dark:hover:text-[#F2EDE4]"
              >
                <FilePlus2 className="h-3 w-3" />
                ADD
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              {pdfDoc &&
                Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNumber) => (
                  <PageThumbnail
                    key={`${document.revision}-${pageNumber}`}
                    pdfDoc={pdfDoc}
                    pageNumber={pageNumber}
                    pageCount={pageCount}
                    revision={document.revision}
                    isActive={activePage === pageNumber}
                    isBusy={isMutating}
                    onSelect={handleSelectThumbnail}
                    onRotate={(idx) => void handleRotatePage(idx)}
                    onDelete={(idx) => void handleDeletePage(idx)}
                    onReorder={(from, to) => void handleReorderPages(from, to)}
                  />
                ))}
            </div>

            <div className="border-t border-[#DDD6C7] px-3 py-2 font-mono text-[10px] text-[#8C8375] dark:border-[#2A2723]">
              Drag sheets to reorder
            </div>
          </aside>
        )}

        {/* Center Stage */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Status / Error Floating Banners */}
          {(combinedError || statusNotice) && (
            <div className="pointer-events-none absolute top-14 right-5 z-20 flex flex-col gap-2">
              {statusNotice && (
                <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-[#1D6F52]/30 bg-[#FBF9F4]/95 px-3.5 py-2 text-xs font-medium text-[#175740] shadow-md backdrop-blur-xs dark:border-[#6EE7B7]/30 dark:bg-[#191816]/95 dark:text-[#A7F3D0]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{statusNotice}</span>
                  {/downloaded|exported/i.test(statusNotice) && (
                    <a
                      href="https://buymeacoffee.com/hardiksolanki"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-1 inline-flex items-center gap-1 rounded-full border border-[#D97706]/40 bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E] transition-colors hover:bg-[#FDE68A] dark:border-[#F59E0B]/40 dark:bg-[#F59E0B]/15 dark:text-[#FCD34D] dark:hover:bg-[#F59E0B]/25"
                    >
                      <Coffee className="h-3 w-3" />
                      <span>Buy me a coffee</span>
                    </a>
                  )}
                </div>
              )}
              {combinedError && document && (
                <div
                  role="alert"
                  className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[#E04826]/35 bg-[#FBF9F4]/95 px-3.5 py-2 text-xs font-medium text-[#9A2811] shadow-md backdrop-blur-xs dark:border-[#F25C3B]/40 dark:bg-[#191816]/95 dark:text-[#FFB4A2]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{combinedError}</span>
                </div>
              )}
            </div>
          )}

          {!document ? (
            <div className="drafting-mat flex flex-1 items-center justify-center overflow-auto p-5 sm:p-8">
              <DropZone
                mode={mode}
                error={combinedError}
                onFileSelected={onFileSelected}
                onOpenFileClick={onOpenFileClick}
              />
            </div>
          ) : showSplitStudio ? (
            pdfDoc ? (
              <PdfSplitStudio
                document={document}
                pdfDoc={pdfDoc}
                pageCount={pageCount}
                onNotify={(msg) => setStatusNotice(msg)}
                onError={(msg) => setLocalError(msg)}
              />
            ) : (
              <div className="drafting-mat flex flex-1 flex-col items-center justify-center gap-3 p-8">
                <Loader2 className="h-7 w-7 animate-spin text-[#E04826] dark:text-[#F25C3B]" />
                <span className="font-mono text-xs text-[#6E665A] dark:text-[#9A9184]">
                  LOADING SHEETS FOR SPLITTING…
                </span>
              </div>
            )
          ) : showDocumentReflow ? (
            <DocumentReflowEditor
              document={document}
              showBackToCanvas={isPdfDocument && mode === 'edit-pdf'}
              onBackToCanvas={() => setPdfEditView('canvas')}
              onApplyToCanvas={(pdfBytes) => {
                onConvertToCanvasPdf(pdfBytes);
                setPdfEditView('canvas');
              }}
              onNotify={(msg) => setStatusNotice(msg)}
              onError={(msg) => setLocalError(msg)}
            />
          ) : pdfDoc ? (
            <PdfViewerStage
              pdfDoc={pdfDoc}
              pageCount={pageCount}
              activePage={activePage}
              zoom={zoom}
              revision={document.revision}
              isBusy={isMutating}
              activeTool={activeTool}
              toolSettings={toolSettings}
              annotations={annotations}
              selectedAnnotationId={selectedAnnotationId}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onSelectAnnotation={setSelectedAnnotationId}
              onAddAnnotation={handleAddAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onActivePageChange={setActivePage}
              onZoomChange={setZoom}
              onRotateActivePage={() => void handleRotatePage(activePage - 1)}
              onDeleteActivePage={() => void handleDeletePage(activePage - 1)}
              onMergePdfClick={() => mergeInputRef.current?.click()}
              onSwitchToDocumentMode={() => setPdfEditView('document')}
              onExportPdf={() => void handleExportPdf()}
              scrollRequest={scrollRequest}
            />
          ) : (
            <div className="drafting-mat flex flex-1 flex-col items-center justify-center gap-3 p-8">
              {isLoadingPdf ? (
                <>
                  <Loader2 className="h-7 w-7 animate-spin text-[#E04826] dark:text-[#F25C3B]" />
                  <span className="font-mono text-xs text-[#6E665A] dark:text-[#9A9184]">
                    RENDERING IN LOCAL WORKER…
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onClearDocument}
                  className="rounded-full bg-[#181715] px-4 py-2 text-xs font-semibold text-[#FBF9F4] dark:bg-[#F2EDE4] dark:text-[#151412]"
                >
                  Close Document
                </button>
              )}
            </div>
          )}
        </main>

        {/* Right Inspector Properties Panel */}
        {showCanvasChrome && (
          <PropertiesPanel
            activeTool={activeTool}
            toolSettings={toolSettings}
            selectedAnnotation={selectedAnnotation}
            totalAnnotations={annotations.length}
            pageAnnotationCount={pageAnnotationCount}
            onUpdateToolSettings={(patch) =>
              setToolSettings((prev) => ({ ...prev, ...patch }))
            }
            onUpdateSelectedAnnotation={(patch) => {
              if (selectedAnnotationId) {
                handleUpdateAnnotation(selectedAnnotationId, patch, true);
              }
            }}
            onDeleteSelected={handleDeleteSelected}
            onClearPageAnnotations={() => {
              commitAnnotations(annotations.filter((a) => a.pageNumber !== activePage));
              setSelectedAnnotationId(null);
            }}
            onStampImageClick={() => imageInputRef.current?.click()}
          />
        )}
      </div>

      {/* Bottom Precision Status Bar */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-[#DDD6C7] bg-[#FBF9F4] px-4 font-mono text-[11px] text-[#7A7265] dark:border-[#2A2723] dark:bg-[#171614] dark:text-[#8E8578]">
        <div className="flex items-center gap-4">
          <span>TOOL: {activeTool.toUpperCase()}</span>
          {isPdfDocument && pageCount > 0 && (
            <span>
              SHEET: {activePage}/{pageCount} · ZOOM: {Math.round(zoom * 100)}%
            </span>
          )}
        </div>
        <div className="flex items-center gap-4">
          {document && (
            <button
              type="button"
              onClick={onClearDocument}
              className="hidden hover:text-[#E04826] sm:inline dark:hover:text-[#F25C3B]"
            >
              CLOSE FILE
            </button>
          )}
          <span>
            {document
              ? `${formatFileSize(document.bytes.byteLength)}${
                  annotations.length > 0
                    ? ` · ${annotations.length} UNSAVED`
                    : document.isModified
                      ? ' · EDITED'
                      : ''
                }`
              : 'DESK EMPTY'}
          </span>
          <span className="text-[#1D6F52] dark:text-[#6EE7B7]">
            {isMutating || isLoadingPdf ? '● WORKING' : '● LOCAL WORKER READY'}
          </span>
        </div>
      </footer>
    </div>
  );
}
