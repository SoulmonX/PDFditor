import { useState, type DragEvent } from 'react';
import { AlertCircle, ArrowUpRight, FileText, Lock } from 'lucide-react';
import type { WorkspaceMode } from '../types/document';

interface DropZoneProps {
  mode: WorkspaceMode;
  error: string | null;
  onFileSelected: (file: File) => void;
  onOpenFileClick: () => void;
}

const MODE_COPY: Record<
  WorkspaceMode,
  {
    kicker: string;
    headline: string;
    italicWord: string;
    subtitle: string;
    acceptTag: string;
    capabilities: string[];
  }
> = {
  'edit-pdf': {
    kicker: 'WORKBENCH 01 · DIRECT PDF EDITING',
    headline: 'Place a PDF on the',
    italicWord: 'drafting desk.',
    subtitle:
      'Annotate, patch over existing text, add signatures, reorder pages, and export cleanly — without a single byte leaving your machine.',
    acceptTag: 'FORMAT: .PDF · MAX 100 MB',
    capabilities: ['Reorder & Rotate', 'Text & Whiteout', 'Draw & Sign', 'Lossless Merge'],
  },
  'pdf-to-word': {
    kicker: 'WORKBENCH 02 · PDF TO WORD',
    headline: 'Unpack any PDF into',
    italicWord: 'editable Word.',
    subtitle:
      'Reads text layout, headings, and paragraph hierarchy locally in a Web Worker and assembles a clean .docx document.',
    acceptTag: 'INPUT: .PDF → OUTPUT: .DOCX',
    capabilities: ['Reading Order', 'Heading Styles', 'Worker Thread', 'Scanned Detection'],
  },
  'word-to-pdf': {
    kicker: 'WORKBENCH 03 · WORD TO PDF',
    headline: 'Typeset a Word file to',
    italicWord: 'press-ready PDF.',
    subtitle:
      'Renders your .docx locally with paginated preview and exports a crisp, shareable PDF right from browser memory.',
    acceptTag: 'INPUT: .DOCX → OUTPUT: .PDF',
    capabilities: ['Live Page Preview', 'Margins & Tables', 'Bold & Lists', 'Offline Safe'],
  },
  'split-pdf': {
    kicker: 'WORKBENCH 04 · VISUAL SCISSOR SPLIT',
    headline: 'Slice any PDF with',
    italicWord: 'zero quality loss.',
    subtitle:
      'Click the scissor between any two pages to place cuts. Download each split section individually or all at once as a Windows-ready ZIP.',
    acceptTag: 'FORMAT: .PDF → LOSSLESS PARTS / .ZIP',
    capabilities: ['Click Scissor Cuts', 'Pristine Quality', 'Per-Part Download', '1-Click ZIP'],
  },
};

export function DropZone({ mode, error, onFileSelected, onOpenFileClick }: DropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const copy = MODE_COPY[mode];

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={onOpenFileClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenFileClick();
          }
        }}
        className={`paper-sheet group relative cursor-pointer overflow-hidden rounded-xl border bg-[#FBF9F4] p-8 transition-all sm:p-11 dark:bg-[#191816] ${
          isDragging
            ? 'scale-[1.01] border-[#E04826] dark:border-[#F25C3B]'
            : 'border-[#D8D0C0] hover:border-[#181715] dark:border-[#2E2A25] dark:hover:border-[#787066]'
        }`}
      >
        {/* Print crop marks in the four corners */}
        <span
          className={`pointer-events-none absolute top-3.5 left-3.5 font-mono text-xs transition-colors ${
            isDragging
              ? 'text-[#E04826] dark:text-[#F25C3B]'
              : 'text-[#C5BBA8] dark:text-[#443F38]'
          }`}
        >
          ┌
        </span>
        <span
          className={`pointer-events-none absolute top-3.5 right-3.5 font-mono text-xs transition-colors ${
            isDragging
              ? 'text-[#E04826] dark:text-[#F25C3B]'
              : 'text-[#C5BBA8] dark:text-[#443F38]'
          }`}
        >
          ┐
        </span>
        <span
          className={`pointer-events-none absolute bottom-3.5 left-3.5 font-mono text-xs transition-colors ${
            isDragging
              ? 'text-[#E04826] dark:text-[#F25C3B]'
              : 'text-[#C5BBA8] dark:text-[#443F38]'
          }`}
        >
          └
        </span>
        <span
          className={`pointer-events-none absolute right-3.5 bottom-3.5 font-mono text-xs transition-colors ${
            isDragging
              ? 'text-[#E04826] dark:text-[#F25C3B]'
              : 'text-[#C5BBA8] dark:text-[#443F38]'
          }`}
        >
          ┘
        </span>

        {/* Top editorial kicker */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#DDD6C7] pb-4 dark:border-[#2E2A25]">
          <span className="font-mono text-[11px] font-medium tracking-[0.14em] text-[#E04826] dark:text-[#F25C3B]">
            {copy.kicker}
          </span>
          <span className="font-mono text-[11px] text-[#7D7568] dark:text-[#8E8578]">
            {copy.acceptTag}
          </span>
        </div>

        {/* Main headline */}
        <div className="mt-7">
          <h1 className="font-display text-4xl leading-[1.06] tracking-tight text-[#181715] sm:text-5xl dark:text-[#F2EDE4]">
            {copy.headline}{' '}
            <span className="italic text-[#E04826] dark:text-[#F25C3B]">{copy.italicWord}</span>
          </h1>
          <p className="mt-3.5 max-w-lg text-sm leading-relaxed text-[#5C554B] dark:text-[#A89F91]">
            {copy.subtitle}
          </p>
        </div>

        {/* Action row */}
        <div className="mt-7 flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#181715] px-5 py-2.5 text-sm font-semibold text-[#FBF9F4] transition-all group-hover:bg-[#E04826] dark:bg-[#F2EDE4] dark:text-[#151412] dark:group-hover:bg-[#F25C3B] dark:group-hover:text-white">
            <FileText className="h-4 w-4" />
            {isDragging ? 'Release to load sheet' : 'Drop file or browse'}
            <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>

          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#6E665A] dark:text-[#968D80]">
            <Lock className="h-3.5 w-3.5 text-[#1D6F52] dark:text-[#6EE7B7]" />
            Runs offline in browser memory
          </span>
        </div>

        {/* Capability strip */}
        <div className="mt-8 grid grid-cols-2 gap-2 border-t border-[#E6DFD1] pt-5 sm:grid-cols-4 dark:border-[#292622]">
          {copy.capabilities.map((cap, idx) => (
            <div
              key={cap}
              className="rounded-lg bg-[#F3EEE3]/80 px-2.5 py-2 dark:bg-[#121110]/80"
            >
              <span className="block font-mono text-[10px] text-[#9A9081] dark:text-[#665F55]">
                0{idx + 1}
              </span>
              <span className="mt-0.5 block text-xs font-medium text-[#2A2723] dark:text-[#DED7CB]">
                {cap}
              </span>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#E04826]/35 bg-[#E04826]/8 px-4 py-3 text-sm text-[#9A2811] dark:border-[#F25C3B]/40 dark:bg-[#F25C3B]/12 dark:text-[#FFB4A2]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
