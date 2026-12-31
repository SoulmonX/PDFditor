import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bold,
  Download,
  FileOutput,
  Heading1,
  Heading2,
  Italic,
  Layers,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Pilcrow,
  Underline,
} from 'lucide-react';
import {
  exportHtmlToDocxBlob,
  exportHtmlToPdfBytes,
  triggerBlobDownload,
} from '../services/documentExporter';
import { convertDocxToEditableHtml } from '../services/docxConverter';
import { extractPdfToEditableHtml } from '../services/pdfToDoc';
import { FONT_FAMILY_META, type PdfFontFamily } from '../types/annotations';
import type { LoadedDocument } from '../types/document';

interface DocumentReflowEditorProps {
  document: LoadedDocument;
  showBackToCanvas: boolean;
  onBackToCanvas?: () => void;
  onApplyToCanvas?: (pdfBytes: Uint8Array) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function DocumentReflowEditor({
  document,
  showBackToCanvas,
  onBackToCanvas,
  onApplyToCanvas,
  onNotify,
  onError,
}: DocumentReflowEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isExtracting, setIsExtracting] = useState(true);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [isLikelyScanned, setIsLikelyScanned] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [wordCount, setWordCount] = useState(0);
  const [fontFamily, setFontFamily] = useState<PdfFontFamily>('helvetica');
  const [isExporting, setIsExporting] = useState<'docx' | 'pdf' | 'canvas' | null>(null);
  const [initialHtml, setInitialHtml] = useState<string>('');

  const updateWordCount = () => {
    const text = editorRef.current?.innerText ?? '';
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    setWordCount(words);
  };

  // Unpack PDF or DOCX into editable HTML whenever the document changes
  useEffect(() => {
    let cancelled = false;
    setIsExtracting(true);
    setProgress(null);
    setIsLikelyScanned(false);
    setWarnings([]);

    const run = async () => {
      try {
        if (document.kind === 'pdf') {
          const result = await extractPdfToEditableHtml(document.bytes, (cur, total) => {
            if (!cancelled) setProgress({ current: cur, total });
          });
          if (cancelled) return;
          setIsLikelyScanned(result.isLikelyScanned);
          setInitialHtml(result.html);
        } else {
          const result = await convertDocxToEditableHtml(document.bytes);
          if (cancelled) return;
          setWarnings(result.warnings.slice(0, 3));
          setInitialHtml(result.html);
        }
      } catch (err) {
        if (!cancelled) {
          onError(
            err instanceof Error ? err.message : 'Could not unpack document for editing.',
          );
        }
      } finally {
        if (!cancelled) setIsExtracting(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [document.id, document.revision, document.kind]);

  // Populate contentEditable DOM once extraction finishes
  useEffect(() => {
    if (!isExtracting && editorRef.current) {
      editorRef.current.innerHTML = initialHtml;
      updateWordCount();
    }
  }, [isExtracting, initialHtml]);

  const execFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    window.document.execCommand(command, false, value);
    updateWordCount();
  };

  const getCurrentHtml = () => editorRef.current?.innerHTML ?? initialHtml;

  const baseFileName = document.name.replace(/\.(pdf|docx)$/i, '');

  const handleExportDocx = async () => {
    if (isExporting) return;
    setIsExporting('docx');
    try {
      const blob = await exportHtmlToDocxBlob(getCurrentHtml(), fontFamily);
      triggerBlobDownload(blob, `${baseFileName}.docx`);
      onNotify(`Exported "${baseFileName}.docx" locally.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to export Word file.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportPdf = async () => {
    if (isExporting) return;
    setIsExporting('pdf');
    try {
      const pdfBytes = await exportHtmlToPdfBytes(getCurrentHtml(), fontFamily);
      const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
      triggerBlobDownload(blob, `${baseFileName}-edited.pdf`);
      onNotify(`Exported selectable-text "${baseFileName}-edited.pdf" locally.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to export PDF.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleApplyToCanvas = async () => {
    if (isExporting || !onApplyToCanvas) return;
    setIsExporting('canvas');
    try {
      const pdfBytes = await exportHtmlToPdfBytes(getCurrentHtml(), fontFamily);
      onApplyToCanvas(pdfBytes);
      onNotify('Applied document edits to Canvas Mode — ready to sign, highlight, or export.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to rebuild PDF for Canvas Mode.');
    } finally {
      setIsExporting(null);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Top Document Formatting & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6C7] bg-[#FBF9F4]/95 px-4 py-2 backdrop-blur-xs dark:border-[#2A2723] dark:bg-[#171614]/95">
        {/* Left: Back to Canvas + Rich Text Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {showBackToCanvas && onBackToCanvas && (
            <button
              type="button"
              onClick={onBackToCanvas}
              className="mr-1 inline-flex h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#F3EEE3] px-2.5 text-xs font-medium text-[#181715] transition-colors hover:border-[#181715] dark:border-[#2E2A26] dark:bg-[#22201C] dark:text-[#F2EDE4] dark:hover:border-[#F2EDE4]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Canvas</span>
            </button>
          )}

          {/* Block Styles */}
          <div className="flex items-center gap-0.5 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] p-0.5 dark:border-[#2E2A26] dark:bg-[#1E1C1A]">
            <button
              type="button"
              title="Heading 1"
              onClick={() => execFormat('formatBlock', 'H1')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Heading1 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Heading 2"
              onClick={() => execFormat('formatBlock', 'H2')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Heading2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Body Paragraph"
              onClick={() => execFormat('formatBlock', 'P')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Pilcrow className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Inline Format */}
          <div className="flex items-center gap-0.5 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] p-0.5 dark:border-[#2E2A26] dark:bg-[#1E1C1A]">
            <button
              type="button"
              title="Bold (Ctrl+B)"
              onClick={() => execFormat('bold')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Italic (Ctrl+I)"
              onClick={() => execFormat('italic')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Underline (Ctrl+U)"
              onClick={() => execFormat('underline')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Underline className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Lists & Page Break */}
          <div className="flex items-center gap-0.5 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] p-0.5 dark:border-[#2E2A26] dark:bg-[#1E1C1A]">
            <button
              type="button"
              title="Bullet List"
              onClick={() => execFormat('insertUnorderedList')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Numbered List"
              onClick={() => execFormat('insertOrderedList')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <ListOrdered className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Insert Page Break"
              onClick={() => execFormat('insertHorizontalRule')}
              className="flex h-6 w-6 items-center justify-center rounded text-[#4C473F] hover:bg-[#EFE9DC] hover:text-[#181715] dark:text-[#BDB4A6] dark:hover:bg-[#2A2723] dark:hover:text-[#F2EDE4]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Typeface Switcher */}
          <div className="hidden items-center gap-0.5 rounded-md border border-[#DDD6C7] bg-[#F2ECE0] p-0.5 lg:flex dark:border-[#2E2A26] dark:bg-[#11100F]">
            {(Object.keys(FONT_FAMILY_META) as PdfFontFamily[]).map((fam) => (
              <button
                key={fam}
                type="button"
                onClick={() => setFontFamily(fam)}
                style={{ fontFamily: FONT_FAMILY_META[fam].css }}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  fontFamily === fam
                    ? 'bg-[#181715] text-[#FBF9F4] dark:bg-[#F2EDE4] dark:text-[#151412]'
                    : 'text-[#5C564C] hover:text-[#181715] dark:text-[#9A9184] dark:hover:text-[#F2EDE4]'
                }`}
              >
                {FONT_FAMILY_META[fam].shortLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Export Actions */}
        <div className="flex items-center gap-1.5">
          <span className="mr-1 hidden font-mono text-[11px] text-[#7A7265] xl:inline dark:text-[#8E8578]">
            {wordCount.toLocaleString()} WORDS
          </span>

          {onApplyToCanvas && (
            <button
              type="button"
              disabled={isExtracting || isExporting !== null}
              onClick={() => void handleApplyToCanvas()}
              title="Rebuild PDF from your edits and open in Canvas Mode for signing or stamping"
              className="hidden h-7 items-center gap-1 rounded-md border border-[#DDD6C7] bg-[#FBF9F4] px-2.5 text-xs font-medium text-[#2A2723] transition-colors hover:border-[#181715] disabled:opacity-40 lg:inline-flex dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#DED7CB] dark:hover:border-[#F2EDE4]"
            >
              {isExporting === 'canvas' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5" />
              )}
              <span>To Canvas</span>
            </button>
          )}

          <button
            type="button"
            disabled={isExtracting || isExporting !== null}
            onClick={() => void handleExportDocx()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#181715] bg-[#FBF9F4] px-3 text-xs font-semibold text-[#181715] transition-colors hover:bg-[#181715] hover:text-[#FBF9F4] disabled:opacity-40 dark:border-[#F2EDE4] dark:bg-[#1E1C1A] dark:text-[#F2EDE4] dark:hover:bg-[#F2EDE4] dark:hover:text-[#151412]"
          >
            {isExporting === 'docx' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileOutput className="h-3.5 w-3.5" />
            )}
            <span>Export .DOCX</span>
          </button>

          <button
            type="button"
            disabled={isExtracting || isExporting !== null}
            onClick={() => void handleExportPdf()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#E04826] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#C93C1D] disabled:opacity-40 dark:bg-[#F25C3B] dark:hover:bg-[#E04826]"
          >
            {isExporting === 'pdf' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Export .PDF</span>
          </button>
        </div>
      </div>

      {/* Main Editable Paper Mat */}
      <div className="drafting-mat flex-1 overflow-auto px-4 py-7 sm:px-8">
        {isExtracting ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-xl border border-[#DDD6C7] bg-[#FBF9F4] p-10 text-center shadow-sm dark:border-[#2A2723] dark:bg-[#191816]">
            <Loader2 className="h-7 w-7 animate-spin text-[#E04826] dark:text-[#F25C3B]" />
            <p className="mt-4 font-display text-2xl text-[#181715] dark:text-[#F2EDE4]">
              Unpacking document locally…
            </p>
            <p className="mt-1 font-mono text-xs text-[#7A7265] dark:text-[#8E8578]">
              {progress
                ? `Reading sheet ${progress.current} of ${progress.total}`
                : 'Parsing structure in browser memory'}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-[794px] flex-col gap-4">
            {/* Scanned / Image-Only PDF Notice (Checkpoint P4-3) */}
            {isLikelyScanned && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-[#E04826]/40 bg-[#FBF9F4] p-4 text-sm text-[#8F2610] shadow-xs dark:border-[#F25C3B]/45 dark:bg-[#221714] dark:text-[#FFB4A2]"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#E04826] dark:text-[#F25C3B]" />
                <div>
                  <div className="font-semibold">Scanned or image-only PDF detected</div>
                  <p className="mt-1 text-xs leading-relaxed opacity-90">
                    This PDF contains almost no selectable text, so Word-style text extraction
                    cannot recover editable paragraphs. Switch back to{' '}
                    <strong>Canvas Mode</strong> to add text boxes, whiteout patches, or
                    signatures directly over the scanned pages.
                  </p>
                </div>
              </div>
            )}

            {/* Subtle Reflow Notice */}
            {!isLikelyScanned && document.kind === 'pdf' && (
              <div className="flex items-center justify-between rounded-lg border border-[#DDD6C7] bg-[#FBF9F4]/90 px-3.5 py-2 text-xs text-[#5C564C] dark:border-[#2A2723] dark:bg-[#191816]/90 dark:text-[#A89F91]">
                <span>
                  <strong>Document Mode:</strong> Edit any word or paragraph directly with full
                  reflow, then export to <strong>.DOCX</strong> or <strong>.PDF</strong>.
                </span>
                <span className="hidden font-mono text-[10px] text-[#8E8578] sm:inline">
                  DASHED LINE = PAGE BREAK
                </span>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="rounded-lg border border-[#DDD6C7] bg-[#FBF9F4]/90 px-3.5 py-2 text-xs text-[#6E665A] dark:border-[#2A2723] dark:bg-[#191816]/90 dark:text-[#9A9184]">
                Word import note: {warnings[0]}
              </div>
            )}

            {/* Tactile White A4 Paper Sheet */}
            <div className="paper-sheet rounded-sm border border-[#D8D0C0] bg-white px-8 py-10 sm:px-14 sm:py-14 dark:border-[#2E2A25]">
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                onInput={updateWordCount}
                style={{ fontFamily: FONT_FAMILY_META[fontFamily].css }}
                className="doc-editor min-h-[820px] outline-none"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
