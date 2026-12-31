import { loadPdfJsDocument } from './pdfEngine';

export interface PdfExtractionResult {
  html: string;
  pageCount: number;
  totalChars: number;
  isLikelyScanned: boolean;
}

interface RawSpan {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

interface GroupedLine {
  y: number;
  x: number;
  fontSize: number;
  spans: RawSpan[];
  text: string;
  boldRatio: number;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function detectStyleFromFontName(fontName: string): { bold: boolean; italic: boolean } {
  const lower = fontName.toLowerCase();
  const bold =
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('semibold') ||
    lower.includes('demi');
  const italic = lower.includes('italic') || lower.includes('oblique');
  return { bold, italic };
}

function renderLineSpansHtml(spans: RawSpan[]): string {
  let html = '';
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    const escaped = escapeHtml(span.text);
    if (!escaped) continue;

    // Insert a space between adjacent spans when PDF separates words into distinct items
    const prev = spans[i - 1];
    if (prev && !prev.text.endsWith(' ') && !span.text.startsWith(' ')) {
      const gap = span.x - (prev.x + prev.text.length * prev.fontSize * 0.42);
      if (gap > span.fontSize * 0.15) {
        html += ' ';
      }
    }

    if (span.bold && span.italic) {
      html += `<strong><em>${escaped}</em></strong>`;
    } else if (span.bold) {
      html += `<strong>${escaped}</strong>`;
    } else if (span.italic) {
      html += `<em>${escaped}</em>`;
    } else {
      html += escaped;
    }
  }
  return html.trim();
}

const BULLET_PREFIX_RE = /^(?:[•●▪■◦‣–—-]\s+|\*\s+)/;

/**
 * Extracts structured, reflowable HTML from a PDF binary using the local PDF.js worker.
 * Preserves reading order, headings, bold/italic spans, bullet lists, and paragraphs,
 * while detecting scanned/image-only PDFs gracefully.
 */
export async function extractPdfToEditableHtml(
  bytes: Uint8Array,
  onProgress?: (currentPage: number, totalPages: number) => void,
): Promise<PdfExtractionResult> {
  const { doc, destroy } = await loadPdfJsDocument(bytes);

  try {
    const pageCount = doc.numPages;
    const allPageLines: GroupedLine[][] = [];
    const allFontSizes: number[] = [];
    let totalChars = 0;

    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      onProgress?.(pageNum, pageCount);

      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const styles = textContent.styles ?? {};

      const spans: RawSpan[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem)) continue;
        const text = rawItem.str;
        if (!text || !text.trim()) continue;

        const transform = rawItem.transform;
        const x = transform[4];
        const y = transform[5];
        const fontSize = Math.max(
          6,
          Math.round(Math.hypot(transform[0], transform[1]) * 10) / 10,
        );

        const styleObj = styles[rawItem.fontName];
        const fontDescriptor = `${rawItem.fontName ?? ''} ${styleObj?.fontFamily ?? ''}`;
        const { bold, italic } = detectStyleFromFontName(fontDescriptor);

        spans.push({ text, x, y, fontSize, bold, italic });
        allFontSizes.push(fontSize);
        totalChars += text.replace(/\s+/g, '').length;
      }

      // Sort top-to-bottom (higher PDF y = higher on page), then left-to-right
      spans.sort((a, b) => {
        const yDiff = b.y - a.y;
        const tolerance = Math.max(a.fontSize, b.fontSize) * 0.45;
        if (Math.abs(yDiff) > tolerance) return yDiff;
        return a.x - b.x;
      });

      // Group spans into visual lines
      const lines: GroupedLine[] = [];
      for (const span of spans) {
        const lastLine = lines[lines.length - 1];
        const tolerance = Math.max(span.fontSize, lastLine?.fontSize ?? 12) * 0.48;
        if (lastLine && Math.abs(lastLine.y - span.y) <= tolerance) {
          lastLine.spans.push(span);
          lastLine.fontSize = Math.max(lastLine.fontSize, span.fontSize);
        } else {
          lines.push({
            y: span.y,
            x: span.x,
            fontSize: span.fontSize,
            spans: [span],
            text: '',
            boldRatio: 0,
          });
        }
      }

      for (const line of lines) {
        line.spans.sort((a, b) => a.x - b.x);
        line.text = line.spans.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
        const boldChars = line.spans
          .filter((s) => s.bold)
          .reduce((acc, s) => acc + s.text.length, 0);
        line.boldRatio = boldChars / Math.max(line.text.length, 1);
      }

      allPageLines.push(lines);

      // Yield briefly to keep UI responsive on large multi-page PDFs
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }

    const isLikelyScanned =
      totalChars < 25 || (pageCount >= 2 && totalChars / pageCount < 12);

    if (isLikelyScanned) {
      return {
        html: '<p><em>No selectable text was found in this PDF. It appears to be a scanned or image-only document.</em></p>',
        pageCount,
        totalChars,
        isLikelyScanned: true,
      };
    }

    // Compute median body font size for heading heuristics
    allFontSizes.sort((a, b) => a - b);
    const medianSize = allFontSizes[Math.floor(allFontSizes.length / 2)] ?? 11;

    const blocks: string[] = [];

    allPageLines.forEach((lines, pageIdx) => {
      if (pageIdx > 0 && lines.length > 0) {
        blocks.push('<hr data-page-break="true" />');
      }

      let activeListItems: string[] = [];
      let activeParagraphHtml = '';
      let prevLine: GroupedLine | null = null;

      const flushList = () => {
        if (activeListItems.length > 0) {
          blocks.push(`<ul>${activeListItems.map((item) => `<li>${item}</li>`).join('')}</ul>`);
          activeListItems = [];
        }
      };

      const flushParagraph = () => {
        if (activeParagraphHtml.trim()) {
          blocks.push(`<p>${activeParagraphHtml.trim()}</p>`);
          activeParagraphHtml = '';
        }
      };

      for (const line of lines) {
        if (!line.text) continue;

        const isBullet = BULLET_PREFIX_RE.test(line.text);
        const isH1 = line.fontSize >= medianSize * 1.45 && line.text.length < 140;
        const isH2 = !isH1 && line.fontSize >= medianSize * 1.2 && line.text.length < 140;
        const isH3 =
          !isH1 &&
          !isH2 &&
          line.fontSize >= medianSize * 1.06 &&
          line.boldRatio >= 0.75 &&
          line.text.length < 110;

        if (isH1 || isH2 || isH3) {
          flushParagraph();
          flushList();
          const tag = isH1 ? 'h1' : isH2 ? 'h2' : 'h3';
          blocks.push(`<${tag}>${escapeHtml(line.text)}</${tag}>`);
          prevLine = line;
          continue;
        }

        if (isBullet) {
          flushParagraph();
          const cleaned = line.text.replace(BULLET_PREFIX_RE, '').trim();
          activeListItems.push(escapeHtml(cleaned));
          prevLine = line;
          continue;
        }

        flushList();

        const lineHtml = renderLineSpansHtml(line.spans);
        const verticalGap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
        const startsNewParagraph =
          !prevLine ||
          verticalGap > Math.max(line.fontSize, prevLine.fontSize) * 1.65 ||
          Math.abs(line.x - prevLine.x) > 42;

        if (startsNewParagraph) {
          flushParagraph();
          activeParagraphHtml = lineHtml;
        } else {
          // Join wrapped lines smoothly (handling hyphenated word breaks)
          if (activeParagraphHtml.endsWith('-')) {
            activeParagraphHtml = `${activeParagraphHtml.slice(0, -1)}${lineHtml}`;
          } else {
            activeParagraphHtml = `${activeParagraphHtml} ${lineHtml}`;
          }
        }

        prevLine = line;
      }

      flushParagraph();
      flushList();
    });

    return {
      html: blocks.join('\n'),
      pageCount,
      totalChars,
      isLikelyScanned: false,
    };
  } finally {
    await destroy();
  }
}
