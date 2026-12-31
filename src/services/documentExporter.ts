import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { PdfFontFamily } from '../types/annotations';

interface StyledSegment {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/**
 * Walks an inline DOM subtree and extracts flat styled text runs.
 */
function extractInlineSegments(
  node: Node,
  inherited: { bold: boolean; italic: boolean; underline: boolean } = {
    bold: false,
    italic: false,
    underline: false,
  },
): StyledSegment[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    if (!text) return [];
    return [{ text, ...inherited }];
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return [{ text: '\n', ...inherited }];
  }

  const nextStyle = {
    bold: inherited.bold || tag === 'strong' || tag === 'b',
    italic: inherited.italic || tag === 'em' || tag === 'i',
    underline: inherited.underline || tag === 'u',
  };

  const segments: StyledSegment[] = [];
  el.childNodes.forEach((child) => {
    segments.push(...extractInlineSegments(child, nextStyle));
  });
  return segments;
}

/**
 * Exports edited semantic HTML into a genuine Microsoft Word (.docx) Blob
 * completely locally using the `docx` library (lazy-loaded).
 */
export async function exportHtmlToDocxBlob(
  html: string,
  fontFamily: PdfFontFamily = 'helvetica',
): Promise<Blob> {
  const {
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');

  const fontName =
    fontFamily === 'times'
      ? 'Times New Roman'
      : fontFamily === 'courier'
        ? 'Courier New'
        : 'Calibri';

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = parsed.body.firstElementChild ?? parsed.body;

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  const buildRuns = (el: HTMLElement, forceBold = false, sizeHalfPts?: number) => {
    const segments = extractInlineSegments(el);
    return segments.map(
      (seg) =>
        new TextRun({
          text: seg.text,
          bold: forceBold || seg.bold,
          italics: seg.italic,
          underline: seg.underline ? {} : undefined,
          font: fontName,
          size: sizeHalfPts,
        }),
    );
  };

  const processNode = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').trim();
      if (text) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text, font: fontName, size: 22 })],
            spacing: { after: 140 },
          }),
        );
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'hr') {
      children.push(new Paragraph({ pageBreakBefore: true }));
      return;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const heading =
        tag === 'h1'
          ? HeadingLevel.HEADING_1
          : tag === 'h2'
            ? HeadingLevel.HEADING_2
            : HeadingLevel.HEADING_3;
      const size = tag === 'h1' ? 36 : tag === 'h2' ? 28 : 24;
      children.push(
        new Paragraph({
          heading,
          children: buildRuns(el, true, size),
          spacing: { before: 220, after: 120 },
        }),
      );
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.querySelectorAll(':scope > li'));
      items.forEach((li, index) => {
        const prefix = tag === 'ol' ? `${index + 1}. ` : '';
        const runs = buildRuns(li as HTMLElement, false, 22);
        if (prefix) {
          runs.unshift(new TextRun({ text: prefix, font: fontName, size: 22 }));
        }
        children.push(
          new Paragraph({
            bullet: tag === 'ul' ? { level: 0 } : undefined,
            children: runs,
            spacing: { after: 80 },
          }),
        );
      });
      return;
    }

    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return;

      const docxRows = rows.map((tr) => {
        const cells = Array.from(tr.querySelectorAll('th, td'));
        const isHeaderRow = tr.querySelector('th') !== null;
        return new TableRow({
          children: cells.map(
            (cell) =>
              new TableCell({
                children: [
                  new Paragraph({
                    children: buildRuns(cell as HTMLElement, isHeaderRow, 20),
                  }),
                ],
              }),
          ),
        });
      });

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: docxRows,
        }),
      );
      children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
      return;
    }

    if (tag === 'p' || tag === 'div' || tag === 'blockquote') {
      // If a div contains nested block elements, recurse into children
      const hasBlockChild = Array.from(el.children).some((c) =>
        ['p', 'div', 'h1', 'h2', 'h3', 'ul', 'ol', 'table', 'hr'].includes(
          c.tagName.toLowerCase(),
        ),
      );
      if (tag === 'div' && hasBlockChild) {
        el.childNodes.forEach((child) => processNode(child));
        return;
      }

      const runs = buildRuns(el, false, 22);
      if (runs.length > 0) {
        children.push(
          new Paragraph({
            children: runs,
            spacing: { after: 140 },
          }),
        );
      }
      return;
    }

    // Fallback for any other element
    const runs = buildRuns(el, false, 22);
    if (runs.length > 0) {
      children.push(new Paragraph({ children: runs, spacing: { after: 120 } }));
    }
  };

  root.childNodes.forEach((node) => processNode(node));

  if (children.length === 0) {
    children.push(new Paragraph({ text: '' }));
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

/**
 * Sanitizes Unicode characters unsupported by PDF StandardFonts (WinAnsi)
 * so pdf-lib never throws an encoding error during local PDF generation.
 */
function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u25CF\u25AA\u25A0\u25E6\u2023]/g, '\u2022')
    .replace(/[^\x20-\x7E\xA0-\xFF\u2022\n\r\t]/g, '');
}

function getStandardFontsForFamily(family: PdfFontFamily) {
  if (family === 'times') {
    return {
      regular: StandardFonts.TimesRoman,
      bold: StandardFonts.TimesRomanBold,
      italic: StandardFonts.TimesRomanItalic,
      boldItalic: StandardFonts.TimesRomanBoldItalic,
    };
  }
  if (family === 'courier') {
    return {
      regular: StandardFonts.Courier,
      bold: StandardFonts.CourierBold,
      italic: StandardFonts.CourierOblique,
      boldItalic: StandardFonts.CourierBoldOblique,
    };
  }
  return {
    regular: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    italic: StandardFonts.HelveticaOblique,
    boldItalic: StandardFonts.HelveticaBoldOblique,
  };
}

/**
 * Typesets edited semantic HTML directly into a crisp, multi-page, selectable-text
 * PDF binary using pdf-lib with proper margins, headings, bold/italic spans, lists,
 * tables, and automatic page breaks.
 */
export async function exportHtmlToPdfBytes(
  html: string,
  fontFamily: PdfFontFamily = 'helvetica',
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontSpec = getStandardFontsForFamily(fontFamily);
  const fonts = {
    regular: await pdfDoc.embedFont(fontSpec.regular),
    bold: await pdfDoc.embedFont(fontSpec.bold),
    italic: await pdfDoc.embedFont(fontSpec.italic),
    boldItalic: await pdfDoc.embedFont(fontSpec.boldItalic),
  };

  const PAGE_W = 595.28; // A4 width in pt
  const PAGE_H = 841.89; // A4 height in pt
  const MARGIN_X = 56;
  const MARGIN_TOP = 60;
  const MARGIN_BOTTOM = 58;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const INK = rgb(0.095, 0.09, 0.082);
  const MUTED_BORDER = rgb(0.76, 0.74, 0.7);
  const HEADER_FILL = rgb(0.95, 0.94, 0.91);

  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      cursorY = PAGE_H - MARGIN_TOP;
    }
  };

  const pickFont = (bold: boolean, italic: boolean): PDFFont => {
    if (bold && italic) return fonts.boldItalic;
    if (bold) return fonts.bold;
    if (italic) return fonts.italic;
    return fonts.regular;
  };

  /**
   * Word-wraps styled inline segments across lines and draws them cleanly.
   */
  const drawStyledParagraph = (
    segments: StyledSegment[],
    options: {
      fontSize: number;
      lineHeight: number;
      indentX?: number;
      spaceAfter?: number;
      forceBold?: boolean;
      prefix?: string;
    },
  ) => {
    const indent = options.indentX ?? 0;
    const maxWidth = CONTENT_W - indent;
    const startX = MARGIN_X + indent;

    // Tokenize segments into words while preserving whitespace & style
    const tokens: Array<{ text: string; bold: boolean; italic: boolean; isNewline?: boolean }> =
      [];

    if (options.prefix) {
      tokens.push({
        text: sanitizeForWinAnsi(options.prefix),
        bold: options.forceBold ?? false,
        italic: false,
      });
    }

    for (const seg of segments) {
      const clean = sanitizeForWinAnsi(seg.text);
      const parts = clean.split(/(\n)/);
      for (const part of parts) {
        if (part === '\n') {
          tokens.push({ text: '', bold: false, italic: false, isNewline: true });
          continue;
        }
        const words = part.match(/\S+\s*|\s+/g) ?? [];
        for (const w of words) {
          tokens.push({
            text: w,
            bold: Boolean(options.forceBold || seg.bold),
            italic: seg.italic,
          });
        }
      }
    }

    if (tokens.length === 0) return;

    type LineToken = { text: string; font: PDFFont; width: number };
    const lines: LineToken[][] = [[]];
    let currentWidth = 0;

    for (const tok of tokens) {
      if (tok.isNewline) {
        lines.push([]);
        currentWidth = 0;
        continue;
      }
      const font = pickFont(tok.bold, tok.italic);
      const width = font.widthOfTextAtSize(tok.text, options.fontSize);

      if (currentWidth + width > maxWidth && lines[lines.length - 1].length > 0) {
        const trimmed = tok.text.trimStart();
        const trimmedWidth = font.widthOfTextAtSize(trimmed, options.fontSize);
        lines.push([{ text: trimmed, font, width: trimmedWidth }]);
        currentWidth = trimmedWidth;
      } else {
        lines[lines.length - 1].push({ text: tok.text, font, width });
        currentWidth += width;
      }
    }

    for (const line of lines) {
      ensureSpace(options.lineHeight);
      let x = startX;
      const baselineY = cursorY - options.fontSize;
      for (const tok of line) {
        if (tok.text) {
          page.drawText(tok.text, {
            x,
            y: baselineY,
            size: options.fontSize,
            font: tok.font,
            color: INK,
          });
        }
        x += tok.width;
      }
      cursorY -= options.lineHeight;
    }

    cursorY -= options.spaceAfter ?? 8;
  };

  const drawTable = (tableEl: HTMLElement) => {
    const rows = Array.from(tableEl.querySelectorAll('tr'));
    if (rows.length === 0) return;

    const colCount = Math.max(
      1,
      ...rows.map((tr) => tr.querySelectorAll('th, td').length),
    );
    const colWidth = CONTENT_W / colCount;
    const cellPadX = 6;
    const cellPadY = 5;
    const fontSize = 9.5;
    const lineHeight = 13;

    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll('th, td'));
      const isHeader = tr.querySelector('th') !== null;
      const font = isHeader ? fonts.bold : fonts.regular;

      // Wrap each cell's text to compute row height
      const wrappedCells: string[][] = cells.map((cell) => {
        const raw = sanitizeForWinAnsi((cell.textContent ?? '').trim().replace(/\s+/g, ' '));
        if (!raw) return [''];
        const words = raw.split(' ');
        const lines: string[] = [];
        let current = '';
        for (const word of words) {
          const candidate = current ? `${current} ${word}` : word;
          if (font.widthOfTextAtSize(candidate, fontSize) <= colWidth - cellPadX * 2) {
            current = candidate;
          } else {
            if (current) lines.push(current);
            current = word;
          }
        }
        if (current) lines.push(current);
        return lines;
      });

      const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
      const rowHeight = maxLines * lineHeight + cellPadY * 2;
      ensureSpace(rowHeight + 4);

      const rowTop = cursorY;
      const rowBottom = rowTop - rowHeight;

      for (let c = 0; c < colCount; c += 1) {
        const cellX = MARGIN_X + c * colWidth;
        if (isHeader) {
          page.drawRectangle({
            x: cellX,
            y: rowBottom,
            width: colWidth,
            height: rowHeight,
            color: HEADER_FILL,
          });
        }
        page.drawRectangle({
          x: cellX,
          y: rowBottom,
          width: colWidth,
          height: rowHeight,
          borderColor: MUTED_BORDER,
          borderWidth: 0.6,
        });

        const cellLines = wrappedCells[c] ?? [];
        cellLines.forEach((lineText, idx) => {
          page.drawText(lineText, {
            x: cellX + cellPadX,
            y: rowTop - cellPadY - fontSize - idx * lineHeight,
            size: fontSize,
            font,
            color: INK,
          });
        });
      }

      cursorY = rowBottom;
    }

    cursorY -= 12;
  };

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = parsed.body.firstElementChild ?? parsed.body;

  const processNode = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').trim();
      if (text) {
        drawStyledParagraph([{ text, bold: false, italic: false, underline: false }], {
          fontSize: 11,
          lineHeight: 16,
          spaceAfter: 8,
        });
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'hr') {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      cursorY = PAGE_H - MARGIN_TOP;
      return;
    }

    if (tag === 'h1') {
      cursorY -= 4;
      drawStyledParagraph(extractInlineSegments(el), {
        fontSize: 19,
        lineHeight: 25,
        forceBold: true,
        spaceAfter: 10,
      });
      return;
    }

    if (tag === 'h2') {
      cursorY -= 3;
      drawStyledParagraph(extractInlineSegments(el), {
        fontSize: 15,
        lineHeight: 21,
        forceBold: true,
        spaceAfter: 8,
      });
      return;
    }

    if (tag === 'h3') {
      cursorY -= 2;
      drawStyledParagraph(extractInlineSegments(el), {
        fontSize: 12.5,
        lineHeight: 18,
        forceBold: true,
        spaceAfter: 6,
      });
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.querySelectorAll(':scope > li'));
      items.forEach((li, index) => {
        const prefix = tag === 'ol' ? `${index + 1}. ` : '\u2022  ';
        drawStyledParagraph(extractInlineSegments(li), {
          fontSize: 11,
          lineHeight: 16,
          indentX: 16,
          spaceAfter: 4,
          prefix,
        });
      });
      cursorY -= 6;
      return;
    }

    if (tag === 'table') {
      drawTable(el);
      return;
    }

    if (tag === 'div') {
      const hasBlockChild = Array.from(el.children).some((c) =>
        ['p', 'div', 'h1', 'h2', 'h3', 'ul', 'ol', 'table', 'hr'].includes(
          c.tagName.toLowerCase(),
        ),
      );
      if (hasBlockChild) {
        el.childNodes.forEach((child) => processNode(child));
        return;
      }
    }

    const segments = extractInlineSegments(el);
    if (segments.some((s) => s.text.trim().length > 0)) {
      drawStyledParagraph(segments, {
        fontSize: 11,
        lineHeight: 16.5,
        spaceAfter: 9,
      });
    }
  };

  root.childNodes.forEach((node) => processNode(node));

  return pdfDoc.save();
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = fileName;
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
