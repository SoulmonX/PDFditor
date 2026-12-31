export type StudioTool =
  | 'select'
  | 'text'
  | 'whiteout'
  | 'draw'
  | 'highlight'
  | 'rect'
  | 'image';

export type PdfFontFamily = 'helvetica' | 'times' | 'courier';

export const FONT_FAMILY_META: Record<
  PdfFontFamily,
  { label: string; shortLabel: string; css: string }
> = {
  helvetica: {
    label: 'Helvetica (Sans)',
    shortLabel: 'Sans',
    css: 'Helvetica, Arial, sans-serif',
  },
  times: {
    label: 'Times (Serif)',
    shortLabel: 'Serif',
    css: '"Times New Roman", Times, Georgia, serif',
  },
  courier: {
    label: 'Courier (Mono)',
    shortLabel: 'Mono',
    css: '"Courier New", Courier, monospace',
  },
};

export interface BaseAnnotation {
  id: string;
  pageNumber: number; // 1-based page number
}

export interface TextAnnotation extends BaseAnnotation {
  type: 'text';
  x: number; // normalized 0..1 from top-left
  y: number; // normalized 0..1 from top-left
  text: string;
  fontSize: number; // PDF points (e.g., 16)
  fontFamily: PdfFontFamily;
  color: string; // hex #RRGGBB
  bold: boolean;
  italic: boolean;
}

export interface BoxAnnotation extends BaseAnnotation {
  type: 'whiteout' | 'highlight' | 'rect';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  color: string; // hex #RRGGBB
  strokeWidth?: number; // PDF points (for rect)
}

export interface DrawAnnotation extends BaseAnnotation {
  type: 'draw';
  points: Array<{ x: number; y: number }>; // normalized 0..1
  color: string;
  strokeWidth: number; // PDF points
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
}

export type PdfAnnotation =
  | TextAnnotation
  | BoxAnnotation
  | DrawAnnotation
  | ImageAnnotation;

export interface ToolStyleSettings {
  textColor: string;
  fontSize: number;
  fontFamily: PdfFontFamily;
  bold: boolean;
  italic: boolean;
  whiteoutColor: string;
  drawColor: string;
  strokeWidth: number;
  highlightColor: string;
  rectColor: string;
}

export const DEFAULT_TOOL_SETTINGS: ToolStyleSettings = {
  textColor: '#181715',
  fontSize: 16,
  fontFamily: 'helvetica',
  bold: false,
  italic: false,
  whiteoutColor: '#FFFFFF',
  drawColor: '#181715',
  strokeWidth: 2.5,
  highlightColor: '#FDE047',
  rectColor: '#E04826',
};
