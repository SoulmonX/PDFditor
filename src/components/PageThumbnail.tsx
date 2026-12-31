import { useEffect, useRef, useState, type DragEvent } from 'react';
import { GripVertical, RotateCw, Trash2 } from 'lucide-react';
import { renderPdfPage, type PdfJsDocument } from '../services/pdfEngine';

interface PageThumbnailProps {
  pdfDoc: PdfJsDocument;
  pageNumber: number; // 1-based
  pageCount: number;
  revision: number;
  isActive: boolean;
  isBusy: boolean;
  onSelect: (pageNumber: number) => void;
  onRotate: (pageIndex: number) => void;
  onDelete: (pageIndex: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

export function PageThumbnail({
  pdfDoc,
  pageNumber,
  pageCount,
  revision,
  isActive,
  isBusy,
  onSelect,
  onRotate,
  onDelete,
  onReorder,
}: PageThumbnailProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Lazy-render thumbnails only when scrolled near viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible || !canvasRef.current) return;

    const render = renderPdfPage(pdfDoc, pageNumber, canvasRef.current, 0.28);
    render.promise.catch(() => {
      // Ignore cancellation errors on rapid revision switches
    });

    return () => render.cancel();
  }, [pdfDoc, pageNumber, revision, isVisible]);

  const pageIndex = pageNumber - 1;

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(pageIndex));
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const fromIndex = Number.parseInt(event.dataTransfer.getData('text/plain'), 10);
    if (!Number.isNaN(fromIndex) && fromIndex !== pageIndex) {
      onReorder(fromIndex, pageIndex);
    }
  };

  return (
    <div
      ref={containerRef}
      draggable={!isBusy}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => onSelect(pageNumber)}
      className={`group relative flex cursor-pointer flex-col items-center rounded-lg border p-2 transition-all ${
        isDragOver
          ? 'border-[#E04826] bg-[#E04826]/10 ring-2 ring-[#E04826]/30 dark:border-[#F25C3B] dark:bg-[#F25C3B]/15'
          : isActive
            ? 'border-[#181715] bg-[#FBF9F4] shadow-sm dark:border-[#F2EDE4] dark:bg-[#1F1D1A]'
            : 'border-transparent hover:border-[#CFC6B4] hover:bg-[#FBF9F4]/70 dark:hover:border-[#34302A] dark:hover:bg-[#1C1A17]'
      }`}
    >
      {/* Thumbnail Canvas Frame */}
      <div className="relative flex min-h-[120px] w-full items-center justify-center overflow-hidden rounded border border-[#DDD6C7] bg-white shadow-xs dark:border-[#2E2A25]">
        <canvas ref={canvasRef} className="max-h-[156px] max-w-full object-contain" />

        {/* Hover Quick Actions */}
        <div
          className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRotate(pageIndex)}
            title="Rotate 90° clockwise"
            className="flex h-6 w-6 items-center justify-center rounded bg-[#181715]/85 text-[#FBF9F4] backdrop-blur-xs transition-colors hover:bg-[#E04826] disabled:opacity-40"
          >
            <RotateCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={isBusy || pageCount <= 1}
            onClick={() => onDelete(pageIndex)}
            title={pageCount <= 1 ? 'Cannot delete last page' : 'Delete page'}
            className="flex h-6 w-6 items-center justify-center rounded bg-[#181715]/85 text-[#FBF9F4] backdrop-blur-xs transition-colors hover:bg-[#E04826] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>

        {/* Drag Grip Indicator */}
        <div className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-[#181715]/70 p-0.5 text-[#FBF9F4] opacity-0 transition-opacity group-hover:opacity-100">
          <GripVertical className="h-3 w-3" />
        </div>
      </div>

      {/* Sheet Number Label */}
      <div className="mt-1.5 flex w-full items-center justify-between px-0.5 font-mono text-[10px]">
        <span
          className={
            isActive
              ? 'font-semibold text-[#E04826] dark:text-[#F25C3B]'
              : 'text-[#7A7265] dark:text-[#8E8578]'
          }
        >
          {String(pageNumber).padStart(2, '0')}
        </span>
        {isActive && (
          <span className="h-1.5 w-1.5 rounded-full bg-[#E04826] dark:bg-[#F25C3B]" />
        )}
      </div>
    </div>
  );
}
