import { useRef, useState, type PointerEvent } from 'react';
import {
  FONT_FAMILY_META,
  type BoxAnnotation,
  type DrawAnnotation,
  type PdfAnnotation,
  type StudioTool,
  type TextAnnotation,
  type ToolStyleSettings,
} from '../types/annotations';

interface AnnotationLayerProps {
  pageNumber: number;
  width: number;
  height: number;
  scale: number;
  activeTool: StudioTool;
  toolSettings: ToolStyleSettings;
  annotations: PdfAnnotation[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAddAnnotation: (annotation: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>, commitHistory?: boolean) => void;
}

interface DraftBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

export function AnnotationLayer({
  pageNumber,
  width,
  height,
  scale,
  activeTool,
  toolSettings,
  annotations,
  selectedId,
  onSelect,
  onAddAnnotation,
  onUpdateAnnotation,
}: AnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const [draftPoints, setDraftPoints] = useState<Array<{ x: number; y: number }> | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const dragRef = useRef<DragState | null>(null);

  if (width <= 0 || height <= 0) return null;

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  };

  const handleLayerPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;

    // Clicking empty canvas in select mode deselects
    if (activeTool === 'select' || activeTool === 'image') {
      onSelect(null);
      setEditingTextId(null);
      return;
    }

    const pt = getNormalizedPoint(event.clientX, event.clientY);

    if (activeTool === 'text') {
      event.preventDefault();
      const newText: TextAnnotation = {
        id: crypto.randomUUID(),
        pageNumber,
        type: 'text',
        x: pt.x,
        y: pt.y,
        text: 'Type here',
        fontSize: toolSettings.fontSize,
        fontFamily: toolSettings.fontFamily,
        color: toolSettings.textColor,
        bold: toolSettings.bold,
        italic: toolSettings.italic,
      };
      onAddAnnotation(newText);
      onSelect(newText.id);
      setEditingTextId(newText.id);
      return;
    }

    if (activeTool === 'draw') {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDraftPoints([pt]);
      onSelect(null);
      return;
    }

    if (activeTool === 'whiteout' || activeTool === 'highlight' || activeTool === 'rect') {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDraftBox({ startX: pt.x, startY: pt.y, currentX: pt.x, currentY: pt.y });
      onSelect(null);
    }
  };

  const handleLayerPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      const dx = (event.clientX - drag.startClientX) / width;
      const dy = (event.clientY - drag.startClientY) / height;

      if (drag.mode === 'move') {
        onUpdateAnnotation(
          drag.id,
          {
            x: clamp01(drag.origX + dx),
            y: clamp01(drag.origY + dy),
          },
          false,
        );
      } else {
        onUpdateAnnotation(
          drag.id,
          {
            width: Math.max(0.02, clamp01(drag.origW + dx)),
            height: Math.max(0.02, clamp01(drag.origH + dy)),
          },
          false,
        );
      }
      return;
    }

    if (draftPoints) {
      const pt = getNormalizedPoint(event.clientX, event.clientY);
      setDraftPoints((prev) => (prev ? [...prev, pt] : [pt]));
      return;
    }

    if (draftBox) {
      const pt = getNormalizedPoint(event.clientX, event.clientY);
      setDraftBox((prev) => (prev ? { ...prev, currentX: pt.x, currentY: pt.y } : null));
    }
  };

  const handleLayerPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      const dx = (event.clientX - drag.startClientX) / width;
      const dy = (event.clientY - drag.startClientY) / height;
      dragRef.current = null;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
        if (drag.mode === 'move') {
          onUpdateAnnotation(
            drag.id,
            {
              x: clamp01(drag.origX + dx),
              y: clamp01(drag.origY + dy),
            },
            true,
          );
        } else {
          onUpdateAnnotation(
            drag.id,
            {
              width: Math.max(0.02, clamp01(drag.origW + dx)),
              height: Math.max(0.02, clamp01(drag.origH + dy)),
            },
            true,
          );
        }
      }
      return;
    }

    if (draftPoints) {
      const finalized = draftPoints;
      setDraftPoints(null);
      if (finalized.length >= 2) {
        const stroke: DrawAnnotation = {
          id: crypto.randomUUID(),
          pageNumber,
          type: 'draw',
          points: finalized,
          color: toolSettings.drawColor,
          strokeWidth: toolSettings.strokeWidth,
        };
        onAddAnnotation(stroke);
        onSelect(stroke.id);
      }
      return;
    }

    if (draftBox) {
      const box = draftBox;
      setDraftBox(null);
      const x = Math.min(box.startX, box.currentX);
      const y = Math.min(box.startY, box.currentY);
      const w = Math.abs(box.currentX - box.startX);
      const h = Math.abs(box.currentY - box.startY);

      if (w >= 0.008 && h >= 0.008) {
        const type =
          activeTool === 'whiteout'
            ? 'whiteout'
            : activeTool === 'highlight'
              ? 'highlight'
              : 'rect';
        const color =
          type === 'whiteout'
            ? toolSettings.whiteoutColor
            : type === 'highlight'
              ? toolSettings.highlightColor
              : toolSettings.rectColor;
        const created: BoxAnnotation = {
          id: crypto.randomUUID(),
          pageNumber,
          type,
          x,
          y,
          width: w,
          height: h,
          color,
          strokeWidth: type === 'rect' ? toolSettings.strokeWidth : undefined,
        };
        onAddAnnotation(created);
        onSelect(created.id);
      }
    }
  };

  const startItemDrag = (
    event: PointerEvent<HTMLElement>,
    ann: PdfAnnotation,
    mode: 'move' | 'resize',
  ) => {
    if (activeTool !== 'select' && !(ann.type === 'text' && mode === 'move')) return;
    event.stopPropagation();
    event.preventDefault();
    onSelect(ann.id);
    layerRef.current?.setPointerCapture(event.pointerId);

    if (ann.type === 'draw') return;

    dragRef.current = {
      id: ann.id,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: ann.x,
      origY: ann.y,
      origW: ann.type === 'text' ? 0 : ann.width,
      origH: ann.type === 'text' ? 0 : ann.height,
    };
  };

  const cursorClass =
    activeTool === 'select'
      ? 'cursor-default'
      : activeTool === 'text'
        ? 'cursor-text'
        : 'cursor-crosshair';

  const toPolylinePoints = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p) => `${(p.x * width).toFixed(1)},${(p.y * height).toFixed(1)}`).join(' ');

  return (
    <div
      ref={layerRef}
      style={{ width: `${width}px`, height: `${height}px` }}
      onPointerDown={handleLayerPointerDown}
      onPointerMove={handleLayerPointerMove}
      onPointerUp={handleLayerPointerUp}
      className={`absolute inset-0 z-10 touch-none select-none ${cursorClass}`}
    >
      {/* Freehand SVG Layer */}
      <svg
        width={width}
        height={height}
        className="pointer-events-none absolute inset-0 overflow-visible"
      >
        {annotations
          .filter((a): a is DrawAnnotation => a.type === 'draw')
          .map((stroke) => {
            const isSelected = stroke.id === selectedId;
            return (
              <g key={stroke.id}>
                {isSelected && (
                  <polyline
                    points={toPolylinePoints(stroke.points)}
                    fill="none"
                    stroke="#E04826"
                    strokeOpacity={0.35}
                    strokeWidth={stroke.strokeWidth * scale + 6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                <polyline
                  points={toPolylinePoints(stroke.points)}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.strokeWidth * scale}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={activeTool === 'select' ? 'pointer-events-auto cursor-pointer' : ''}
                  onPointerDown={(e) => {
                    if (activeTool === 'select') {
                      e.stopPropagation();
                      onSelect(stroke.id);
                    }
                  }}
                />
              </g>
            );
          })}

        {draftPoints && draftPoints.length >= 2 && (
          <polyline
            points={toPolylinePoints(draftPoints)}
            fill="none"
            stroke={toolSettings.drawColor}
            strokeWidth={toolSettings.strokeWidth * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Boxes, Images, and Text Overlays */}
      {annotations.map((ann) => {
        const isSelected = ann.id === selectedId;

        if (ann.type === 'whiteout' || ann.type === 'highlight' || ann.type === 'rect') {
          const left = ann.x * width;
          const top = ann.y * height;
          const w = ann.width * width;
          const h = ann.height * height;

          return (
            <div
              key={ann.id}
              onPointerDown={(e) => startItemDrag(e, ann, 'move')}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${w}px`,
                height: `${h}px`,
                backgroundColor:
                  ann.type === 'whiteout'
                    ? ann.color
                    : ann.type === 'highlight'
                      ? ann.color
                      : 'transparent',
                opacity: ann.type === 'highlight' ? 0.38 : 1,
                border:
                  ann.type === 'rect'
                    ? `${Math.max(1, (ann.strokeWidth ?? 2) * scale)}px solid ${ann.color}`
                    : isSelected
                      ? '1.5px dashed #E04826'
                      : 'none',
                mixBlendMode: ann.type === 'highlight' ? 'multiply' : 'normal',
              }}
              className={`absolute ${
                activeTool === 'select' ? 'cursor-move' : 'pointer-events-none'
              } ${isSelected ? 'ring-1 ring-[#E04826]' : ''}`}
            >
              {isSelected && activeTool === 'select' && (
                <div
                  onPointerDown={(e) => startItemDrag(e, ann, 'resize')}
                  className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-xs border border-white bg-[#E04826] shadow-xs"
                />
              )}
            </div>
          );
        }

        if (ann.type === 'image') {
          return (
            <div
              key={ann.id}
              onPointerDown={(e) => startItemDrag(e, ann, 'move')}
              style={{
                left: `${ann.x * width}px`,
                top: `${ann.y * height}px`,
                width: `${ann.width * width}px`,
                height: `${ann.height * height}px`,
              }}
              className={`absolute ${
                activeTool === 'select' ? 'cursor-move' : 'pointer-events-none'
              } ${isSelected ? 'ring-2 ring-[#E04826]' : ''}`}
            >
              <img
                src={ann.dataUrl}
                alt="Stamped overlay"
                draggable={false}
                className="h-full w-full object-fill"
              />
              {isSelected && activeTool === 'select' && (
                <div
                  onPointerDown={(e) => startItemDrag(e, ann, 'resize')}
                  className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-xs border border-white bg-[#E04826] shadow-xs"
                />
              )}
            </div>
          );
        }

        if (ann.type === 'text') {
          const isEditing = editingTextId === ann.id;
          return (
            <div
              key={ann.id}
              onPointerDown={(e) => {
                if (isEditing) {
                  e.stopPropagation();
                  return;
                }
                startItemDrag(e, ann, 'move');
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect(ann.id);
                setEditingTextId(ann.id);
              }}
              style={{
                left: `${ann.x * width}px`,
                top: `${ann.y * height}px`,
                fontSize: `${ann.fontSize * scale}px`,
                lineHeight: 1.2,
                color: ann.color,
                fontWeight: ann.bold ? 700 : 400,
                fontStyle: ann.italic ? 'italic' : 'normal',
                fontFamily: FONT_FAMILY_META[ann.fontFamily]?.css ?? FONT_FAMILY_META.helvetica.css,
              }}
              className={`absolute max-w-[90%] rounded-xs px-1 py-0.5 ${
                isSelected ? 'ring-1.5 ring-[#E04826] bg-[#FBF9F4]/30' : ''
              } ${activeTool === 'select' && !isEditing ? 'cursor-move' : ''}`}
            >
              {isEditing ? (
                <textarea
                  autoFocus
                  value={ann.text}
                  rows={Math.max(1, ann.text.split('\n').length)}
                  onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value }, false)}
                  onBlur={() => {
                    onUpdateAnnotation(ann.id, { text: ann.text }, true);
                    setEditingTextId(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') {
                      setEditingTextId(null);
                    }
                  }}
                  style={{
                    fontSize: 'inherit',
                    lineHeight: 'inherit',
                    color: 'inherit',
                    fontWeight: 'inherit',
                    fontStyle: 'inherit',
                    fontFamily: 'inherit',
                  }}
                  className="min-w-[110px] resize-none bg-transparent outline-none"
                />
              ) : (
                <span className="whitespace-pre-wrap">{ann.text || ' '}</span>
              )}
            </div>
          );
        }

        return null;
      })}

      {/* Live Drag Preview for Whiteout / Highlight / Rect */}
      {draftBox && (
        <div
          style={{
            left: `${Math.min(draftBox.startX, draftBox.currentX) * width}px`,
            top: `${Math.min(draftBox.startY, draftBox.currentY) * height}px`,
            width: `${Math.abs(draftBox.currentX - draftBox.startX) * width}px`,
            height: `${Math.abs(draftBox.currentY - draftBox.startY) * height}px`,
            backgroundColor:
              activeTool === 'whiteout'
                ? toolSettings.whiteoutColor
                : activeTool === 'highlight'
                  ? toolSettings.highlightColor
                  : 'transparent',
            opacity: activeTool === 'highlight' ? 0.38 : 1,
            border:
              activeTool === 'rect'
                ? `${Math.max(1, toolSettings.strokeWidth * scale)}px solid ${toolSettings.rectColor}`
                : '1.5px dashed #E04826',
          }}
          className="pointer-events-none absolute"
        />
      )}
    </div>
  );
}
