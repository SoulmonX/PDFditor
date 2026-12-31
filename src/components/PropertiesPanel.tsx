import { Bold, ImagePlus, Italic, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  FONT_FAMILY_META,
  type PdfAnnotation,
  type PdfFontFamily,
  type StudioTool,
  type ToolStyleSettings,
} from '../types/annotations';

interface PropertiesPanelProps {
  activeTool: StudioTool;
  toolSettings: ToolStyleSettings;
  selectedAnnotation: PdfAnnotation | null;
  totalAnnotations: number;
  pageAnnotationCount: number;
  onUpdateToolSettings: (patch: Partial<ToolStyleSettings>) => void;
  onUpdateSelectedAnnotation: (patch: Partial<PdfAnnotation>) => void;
  onDeleteSelected: () => void;
  onClearPageAnnotations: () => void;
  onStampImageClick: () => void;
}

const INK_SWATCHES = ['#181715', '#E04826', '#1D4ED8', '#1D6F52', '#7C3AED', '#FFFFFF'];
const HIGHLIGHT_SWATCHES = ['#FDE047', '#FDA4AF', '#86EFAC', '#93C5FD'];

const TOOL_LABELS: Record<StudioTool, { title: string; hint: string }> = {
  select: {
    title: 'Select & Arrange',
    hint: 'Click any overlay to select, drag to move, drag corner handle to resize, or double-click text to edit.',
  },
  text: {
    title: 'Text Box',
    hint: 'Click anywhere on a sheet to place a text overlay. Double-click later to edit.',
  },
  whiteout: {
    title: 'Whiteout Patch',
    hint: 'Drag across existing PDF text or marks to cover them with an opaque patch.',
  },
  draw: {
    title: 'Freehand & Sign',
    hint: 'Draw signatures or proofreader marks smoothly with your mouse or stylus.',
  },
  highlight: {
    title: 'Highlighter',
    hint: 'Drag a translucent highlight band across key passages.',
  },
  rect: {
    title: 'Rectangle Box',
    hint: 'Drag to frame diagrams, callouts, or tables with a crisp border.',
  },
  image: {
    title: 'Stamp Image',
    hint: 'Insert a local PNG or JPEG (signature, stamp, or logo) onto the active sheet.',
  },
};

export function PropertiesPanel({
  activeTool,
  toolSettings,
  selectedAnnotation,
  totalAnnotations,
  pageAnnotationCount,
  onUpdateToolSettings,
  onUpdateSelectedAnnotation,
  onDeleteSelected,
  onClearPageAnnotations,
  onStampImageClick,
}: PropertiesPanelProps) {
  const info = TOOL_LABELS[activeTool];

  const activeColor =
    selectedAnnotation && selectedAnnotation.type !== 'image'
      ? selectedAnnotation.color
      : activeTool === 'text'
        ? toolSettings.textColor
        : activeTool === 'whiteout'
          ? toolSettings.whiteoutColor
          : activeTool === 'highlight'
            ? toolSettings.highlightColor
            : activeTool === 'rect'
              ? toolSettings.rectColor
              : toolSettings.drawColor;

  const isHighlightContext =
    selectedAnnotation?.type === 'highlight' ||
    (!selectedAnnotation && activeTool === 'highlight');

  const isTextContext =
    selectedAnnotation?.type === 'text' || (!selectedAnnotation && activeTool === 'text');

  const isStrokeContext =
    selectedAnnotation?.type === 'draw' ||
    selectedAnnotation?.type === 'rect' ||
    (!selectedAnnotation && (activeTool === 'draw' || activeTool === 'rect'));

  const handleColorPick = (hex: string) => {
    if (selectedAnnotation && selectedAnnotation.type !== 'image') {
      onUpdateSelectedAnnotation({ color: hex });
      return;
    }
    if (activeTool === 'text') onUpdateToolSettings({ textColor: hex });
    else if (activeTool === 'whiteout') onUpdateToolSettings({ whiteoutColor: hex });
    else if (activeTool === 'highlight') onUpdateToolSettings({ highlightColor: hex });
    else if (activeTool === 'rect') onUpdateToolSettings({ rectColor: hex });
    else onUpdateToolSettings({ drawColor: hex });
  };

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-l border-[#DDD6C7] bg-[#F7F3EA] xl:flex dark:border-[#2A2723] dark:bg-[#151412]">
      <div className="flex items-center justify-between border-b border-[#DDD6C7] px-3.5 py-2.5 dark:border-[#2A2723]">
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#5C564C] dark:text-[#A89F91]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#E04826] dark:text-[#F25C3B]" />
          Inspector
        </span>
        <span className="font-mono text-[10px] text-[#8E8578]">
          {totalAnnotations} EDIT{totalAnnotations === 1 ? '' : 'S'}
        </span>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* Active Tool / Selection Header */}
        <div className="rounded-lg border border-[#DDD6C7] bg-[#FBF9F4] p-3 dark:border-[#2A2723] dark:bg-[#1B1917]">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#E04826] dark:text-[#F25C3B]">
            {selectedAnnotation ? `SELECTED: ${selectedAnnotation.type}` : 'ACTIVE TOOL'}
          </div>
          <div className="mt-0.5 text-sm font-semibold text-[#181715] dark:text-[#F2EDE4]">
            {selectedAnnotation
              ? `${selectedAnnotation.type.charAt(0).toUpperCase()}${selectedAnnotation.type.slice(1)} Overlay`
              : info.title}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#6E665A] dark:text-[#9A9184]">
            {info.hint}
          </p>
        </div>

        {/* Image Stamp Quick Action */}
        {activeTool === 'image' && (
          <button
            type="button"
            onClick={onStampImageClick}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#181715] px-3 py-2 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#E04826] dark:bg-[#F2EDE4] dark:text-[#151412] dark:hover:bg-[#F25C3B] dark:hover:text-white"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            Choose PNG / JPEG to Stamp
          </button>
        )}

        {/* Color Swatches */}
        {(!selectedAnnotation || selectedAnnotation.type !== 'image') &&
          activeTool !== 'image' && (
            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[#7A7265] dark:text-[#8E8578]">
                {isHighlightContext ? 'Highlight Tint' : 'Ink / Fill Color'}
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {(isHighlightContext ? HIGHLIGHT_SWATCHES : INK_SWATCHES).map((hex) => {
                  const selected = activeColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => handleColorPick(hex)}
                      title={hex}
                      style={{ backgroundColor: hex }}
                      className={`h-6 w-6 rounded-full border transition-transform ${
                        selected
                          ? 'scale-110 border-[#E04826] ring-2 ring-[#E04826]/35'
                          : 'border-[#CFC6B4] hover:scale-105 dark:border-[#3D3831]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          )}

        {/* Text Font Family, Size, Bold & Italic */}
        {isTextContext && (
          <div className="space-y-3.5">
            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-[#7A7265] dark:text-[#8E8578]">
                Typeface
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(Object.keys(FONT_FAMILY_META) as PdfFontFamily[]).map((family) => {
                  const activeFamily =
                    selectedAnnotation?.type === 'text'
                      ? selectedAnnotation.fontFamily
                      : toolSettings.fontFamily;
                  const isPicked = activeFamily === family;
                  return (
                    <button
                      key={family}
                      type="button"
                      title={FONT_FAMILY_META[family].label}
                      onClick={() => {
                        if (selectedAnnotation?.type === 'text') {
                          onUpdateSelectedAnnotation({ fontFamily: family });
                        } else {
                          onUpdateToolSettings({ fontFamily: family });
                        }
                      }}
                      style={{ fontFamily: FONT_FAMILY_META[family].css }}
                      className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                        isPicked
                          ? 'border-[#181715] bg-[#181715] text-[#FBF9F4] dark:border-[#F2EDE4] dark:bg-[#F2EDE4] dark:text-[#151412]'
                          : 'border-[#DDD6C7] bg-[#FBF9F4] text-[#4C473F] hover:border-[#181715] dark:border-[#2E2A26] dark:bg-[#1B1917] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]'
                      }`}
                    >
                      {FONT_FAMILY_META[family].shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#7A7265] dark:text-[#8E8578]">
                <span>Font Size</span>
                <span>
                  {selectedAnnotation?.type === 'text'
                    ? selectedAnnotation.fontSize
                    : toolSettings.fontSize}
                  pt
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={48}
                step={1}
                value={
                  selectedAnnotation?.type === 'text'
                    ? selectedAnnotation.fontSize
                    : toolSettings.fontSize
                }
                onChange={(e) => {
                  const fontSize = Number(e.target.value);
                  if (selectedAnnotation?.type === 'text') {
                    onUpdateSelectedAnnotation({ fontSize });
                  } else {
                    onUpdateToolSettings({ fontSize });
                  }
                }}
                className="mt-1.5 w-full accent-[#E04826]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (selectedAnnotation?.type === 'text') {
                    onUpdateSelectedAnnotation({ bold: !selectedAnnotation.bold });
                  } else {
                    onUpdateToolSettings({ bold: !toolSettings.bold });
                  }
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  (selectedAnnotation?.type === 'text'
                    ? selectedAnnotation.bold
                    : toolSettings.bold)
                    ? 'border-[#181715] bg-[#181715] text-[#FBF9F4] dark:border-[#F2EDE4] dark:bg-[#F2EDE4] dark:text-[#151412]'
                    : 'border-[#DDD6C7] bg-[#FBF9F4] text-[#4C473F] hover:border-[#181715] dark:border-[#2E2A26] dark:bg-[#1B1917] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]'
                }`}
              >
                <Bold className="h-3.5 w-3.5" />
                Bold
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedAnnotation?.type === 'text') {
                    onUpdateSelectedAnnotation({ italic: !selectedAnnotation.italic });
                  } else {
                    onUpdateToolSettings({ italic: !toolSettings.italic });
                  }
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  (selectedAnnotation?.type === 'text'
                    ? selectedAnnotation.italic
                    : toolSettings.italic)
                    ? 'border-[#181715] bg-[#181715] text-[#FBF9F4] dark:border-[#F2EDE4] dark:bg-[#F2EDE4] dark:text-[#151412]'
                    : 'border-[#DDD6C7] bg-[#FBF9F4] text-[#4C473F] hover:border-[#181715] dark:border-[#2E2A26] dark:bg-[#1B1917] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4]'
                }`}
              >
                <Italic className="h-3.5 w-3.5" />
                Italic
              </button>
            </div>
          </div>
        )}

        {/* Stroke Width */}
        {isStrokeContext && (
          <div>
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#7A7265] dark:text-[#8E8578]">
              <span>Stroke Width</span>
              <span>
                {selectedAnnotation &&
                (selectedAnnotation.type === 'draw' || selectedAnnotation.type === 'rect')
                  ? (selectedAnnotation.strokeWidth ?? 2)
                  : toolSettings.strokeWidth}
                pt
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={
                selectedAnnotation &&
                (selectedAnnotation.type === 'draw' || selectedAnnotation.type === 'rect')
                  ? (selectedAnnotation.strokeWidth ?? 2)
                  : toolSettings.strokeWidth
              }
              onChange={(e) => {
                const strokeWidth = Number(e.target.value);
                if (
                  selectedAnnotation &&
                  (selectedAnnotation.type === 'draw' || selectedAnnotation.type === 'rect')
                ) {
                  onUpdateSelectedAnnotation({ strokeWidth });
                } else {
                  onUpdateToolSettings({ strokeWidth });
                }
              }}
              className="mt-1.5 w-full accent-[#E04826]"
            />
          </div>
        )}

        {/* Selected Element Delete */}
        {selectedAnnotation && (
          <div className="border-t border-[#DDD6C7] pt-4 dark:border-[#2A2723]">
            <button
              type="button"
              onClick={onDeleteSelected}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E04826]/35 bg-[#E04826]/8 px-3 py-2 text-xs font-semibold text-[#B42F13] transition-colors hover:bg-[#E04826] hover:text-white dark:border-[#F25C3B]/40 dark:bg-[#F25C3B]/12 dark:text-[#FFB4A2] dark:hover:bg-[#F25C3B] dark:hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected Overlay
            </button>
          </div>
        )}
      </div>

      {/* Footer Clear Page Edits */}
      <div className="border-t border-[#DDD6C7] p-3 dark:border-[#2A2723]">
        <button
          type="button"
          disabled={pageAnnotationCount === 0}
          onClick={onClearPageAnnotations}
          className="w-full rounded-md border border-[#DDD6C7] bg-[#FBF9F4] py-1.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#6E665A] transition-colors hover:border-[#E04826] hover:text-[#E04826] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#2E2A26] dark:bg-[#1B1917] dark:text-[#9A9184] dark:hover:border-[#F25C3B] dark:hover:text-[#F25C3B]"
        >
          Clear Sheet Edits ({pageAnnotationCount})
        </button>
      </div>
    </aside>
  );
}
