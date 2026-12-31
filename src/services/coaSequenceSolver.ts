export type CoaScanZone =
  | 'top-bottom'
  | 'top-right'
  | 'bottom-right'
  | 'top-only'
  | 'bottom-only';

export type CoaDetectionRule = 'page-numbering' | 'page-numbering-plus-coa-header';

export interface ParsedPageNumber {
  current: number;
  total: number;
  rawMatch: string;
}

export interface PageScanEvidence {
  pageNumber: number; // 1-based page index in the batch PDF
  source: 'text-layer' | 'ocr';
  rawText: string;
  parsed: ParsedPageNumber | null;
  hasCoaHeader: boolean;
}

export type PageConfidence = 'verified' | 'inferred' | 'review';

export interface PageReviewAnnotation {
  pageNumber: number;
  confidence: PageConfidence;
  label: string; // e.g., "1/3", "2/3 (inferred)", "Unreadable"
  reason?: string;
}

export interface CoaSolveResult {
  cutAfterPages: number[]; // sorted 1-based pages where a cut sits after that page
  annotations: Record<number, PageReviewAnnotation>;
  flaggedPages: number[];
  detectedCoaCount: number;
}

/**
 * Normalizes common OCR character confusions inside page-number tokens
 * (e.g., "Page l of 3", "1 0f 2", "I / 4").
 */
function normalizeNumericToken(token: string): number | null {
  const cleaned = token
    .trim()
    .replace(/[lI|!]/g, '1')
    .replace(/[OoQq]/g, '0')
    .replace(/[Ss]/g, '5')
    .replace(/[Zz]/g, '2')
    .replace(/[Bb]/g, '8');
  if (!/^\d{1,2}$/.test(cleaned)) return null;
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) && n >= 1 && n <= 40 ? n : null;
}

/**
 * Parses page numbering like "Page 1 of 3", "Pg 2/4", "1 of 2", "Sheet 1 of 3".
 * Rejects implausible pairs (e.g., current > total or dates like 12/24 where total > 40).
 */
export function parsePageNumberFromText(rawText: string): ParsedPageNumber | null {
  if (!rawText.trim()) return null;

  // Normalize "0f" -> "of" and collapse whitespace
  const text = rawText
    .replace(/\b0f\b/gi, 'of')
    .replace(/\s+/g, ' ');

  // Priority 1: Explicit keyword ("Page 1 of 3", "Pg. 1/3", "Sheet 2 of 4", "P. 1 of 2")
  const explicitRegex =
    /\b(?:page|pg|p|sheet)\.?\s*([0-9lI|!OoQqSsZzBb]{1,2})\s*(?:of|\/)\s*([0-9lI|!OoQqSsZzBb]{1,2})\b/gi;
  for (const match of text.matchAll(explicitRegex)) {
    const current = normalizeNumericToken(match[1]);
    const total = normalizeNumericToken(match[2]);
    if (current !== null && total !== null && current <= total && total <= 30) {
      return { current, total, rawMatch: match[0] };
    }
  }

  // Priority 2: Bare "1 of 3" (safe because "of" rarely appears in dates)
  const bareOfRegex =
    /\b([0-9lI|!OoQqSsZzBb]{1,2})\s+of\s+([0-9lI|!OoQqSsZzBb]{1,2})\b/gi;
  for (const match of text.matchAll(bareOfRegex)) {
    const current = normalizeNumericToken(match[1]);
    const total = normalizeNumericToken(match[2]);
    if (current !== null && total !== null && current <= total && total <= 30) {
      return { current, total, rawMatch: match[0] };
    }
  }

  // Priority 3: Bare "1 / 3" (stricter: must not look like a date mm/dd/yy or dd/mm/yyyy)
  const bareSlashRegex =
    /(?<![\d/\-.])\b([0-9lI|!]{1,2})\s*\/\s*([0-9lI|!]{1,2})\b(?![\d/\-.])/g;
  for (const match of text.matchAll(bareSlashRegex)) {
    const current = normalizeNumericToken(match[1]);
    const total = normalizeNumericToken(match[2]);
    if (current !== null && total !== null && current <= total && total <= 20) {
      return { current, total, rawMatch: match[0] };
    }
  }

  return null;
}

export function detectCoaHeaderKeyword(rawText: string): boolean {
  return /\b(?:certificate\s+of\s+analysis|c\.?\s*o\.?\s*a\.?|analytical\s+report)\b/i.test(
    rawText,
  );
}

/**
 * Solves cut boundaries across an ordered sequence of scanned COA pages.
 * Uses a self-healing state machine so a single smudged page number in the middle
 * of a multi-page COA doesn't cause false splits.
 */
export function solveCoaCuts(
  evidenceList: PageScanEvidence[],
  rule: CoaDetectionRule,
): CoaSolveResult {
  const n = evidenceList.length;
  if (n === 0) {
    return {
      cutAfterPages: [],
      annotations: {},
      flaggedPages: [],
      detectedCoaCount: 0,
    };
  }

  // Working copy of resolved (possibly healed) page numbers
  const resolved: Array<{
    current: number | null;
    total: number | null;
    inferred: boolean;
  }> = evidenceList.map((ev) => ({
    current: ev.parsed?.current ?? null,
    total: ev.parsed?.total ?? null,
    inferred: false,
  }));

  // Pass 1: Self-heal single-page OCR misses using immediate neighbors
  for (let i = 0; i < n; i += 1) {
    if (resolved[i].current !== null) continue;

    const prev = i > 0 ? resolved[i - 1] : null;
    const next = i < n - 1 ? resolved[i + 1] : null;

    // Case A: Sandwiched inside the same COA (e.g. "1 of 3", [miss], "3 of 3")
    if (
      prev &&
      next &&
      prev.current !== null &&
      prev.total !== null &&
      next.current !== null &&
      next.total !== null &&
      prev.total === next.total &&
      next.current === prev.current + 2
    ) {
      resolved[i] = {
        current: prev.current + 1,
        total: prev.total,
        inferred: true,
      };
      continue;
    }

    // Case B: Last page of a COA missed, followed cleanly by "1 of M"
    if (
      prev &&
      prev.current !== null &&
      prev.total !== null &&
      prev.current === prev.total - 1 &&
      (next === null || next.current === 1)
    ) {
      resolved[i] = {
        current: prev.total,
        total: prev.total,
        inferred: true,
      };
      continue;
    }

    // Case C: First page of a COA missed, preceded by K of K (or start of batch), followed by "2 of M"
    if (
      (prev === null || (prev.current !== null && prev.current === prev.total)) &&
      next &&
      next.current === 2 &&
      next.total !== null &&
      next.total >= 2
    ) {
      resolved[i] = {
        current: 1,
        total: next.total,
        inferred: true,
      };
    }
  }

  // Pass 2: Place cuts & compute per-page confidence
  const cutSet = new Set<number>();
  const annotations: Record<number, PageReviewAnnotation> = {};
  const flaggedPages: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const pageNum = evidenceList[i].pageNumber;
    const curr = resolved[i];
    const prev = i > 0 ? resolved[i - 1] : null;

    let shouldCutBefore = false;
    let needsReview = false;
    let reviewReason: string | undefined;

    if (i > 0) {
      if (curr.current === 1) {
        shouldCutBefore = true;
      } else if (prev && prev.current !== null && prev.total !== null && prev.current === prev.total) {
        // Previous COA explicitly finished at K of K
        shouldCutBefore = true;
      } else if (
        prev &&
        curr.total !== null &&
        prev.total !== null &&
        curr.total !== prev.total
      ) {
        // Total page count changed unexpectedly -> likely a new COA
        shouldCutBefore = true;
        needsReview = true;
        reviewReason = `Page total changed (${prev.total} → ${curr.total})`;
      } else if (
        prev &&
        curr.current !== null &&
        prev.current !== null &&
        curr.current <= prev.current
      ) {
        // Page number went backwards -> new document started
        shouldCutBefore = true;
        needsReview = true;
        reviewReason = `Page number reset (${prev.current} → ${curr.current})`;
      } else if (
        rule === 'page-numbering-plus-coa-header' &&
        curr.current === null &&
        evidenceList[i].hasCoaHeader
      ) {
        shouldCutBefore = true;
        needsReview = true;
        reviewReason = 'Cut inferred from COA header (no page number read)';
      }

      if (shouldCutBefore) {
        cutSet.add(pageNum - 1);
      }
    }

    // Check if this page itself should be flagged for quick human review
    if (curr.current === null || curr.total === null) {
      needsReview = true;
      reviewReason = reviewReason ?? 'No page number detected';
    } else if (
      i > 0 &&
      !shouldCutBefore &&
      prev &&
      prev.current !== null &&
      curr.current !== prev.current + 1
    ) {
      needsReview = true;
      reviewReason = `Expected page ${prev.current + 1}, read ${curr.current} of ${curr.total}`;
    }

    const label =
      curr.current !== null && curr.total !== null
        ? curr.inferred
          ? `${curr.current}/${curr.total} (auto)`
          : `${curr.current}/${curr.total}`
        : 'Unreadable';

    const confidence: PageConfidence = needsReview
      ? 'review'
      : curr.inferred
        ? 'inferred'
        : 'verified';

    annotations[pageNum] = {
      pageNumber: pageNum,
      confidence,
      label,
      reason: reviewReason,
    };

    if (confidence === 'review') {
      flaggedPages.push(pageNum);
    }
  }

  const cutAfterPages = Array.from(cutSet).sort((a, b) => a - b);

  return {
    cutAfterPages,
    annotations,
    flaggedPages,
    detectedCoaCount: cutAfterPages.length + 1,
  };
}

/**
 * Extracts a Batch/Lot # or Product Name from the top header text of Page 1 of a COA
 * and sanitizes it into a Windows-safe filename stem (without .pdf).
 */
export function extractCoaFileStem(headerText: string): string | null {
  if (!headerText.trim()) return null;

  const lines = headerText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const joined = lines.join('\n');

  let lotMatch: string | null = null;
  let productMatch: string | null = null;

  const lotRegex =
    /(?:batch|lot)\s*(?:no\.?|num\.?|number|#|id)?\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-/_]{2,24})/i;
  const mLot = joined.match(lotRegex);
  if (mLot?.[1]) {
    lotMatch = mLot[1].trim();
  }

  const prodRegex =
    /(?:product|material|item|sample)\s*(?:name|code|description)?\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s\-_.,()]{2,32})/i;
  const mProd = joined.match(prodRegex);
  if (mProd?.[1]) {
    productMatch = mProd[1].trim().split(/\s{2,}|\t/)[0].trim();
  }

  let stem = '';
  if (productMatch && lotMatch) {
    stem = `${productMatch}_${lotMatch}`;
  } else if (lotMatch) {
    stem = `COA_${lotMatch}`;
  } else if (productMatch) {
    stem = `COA_${productMatch}`;
  } else {
    return null;
  }

  return sanitizeFileStem(stem);
}

/**
 * Sanitizes a user-edited or auto-extracted filename stem for Windows/macOS ZIP safety.
 */
export function sanitizeFileStem(input: string): string {
  const cleaned = input
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 80);

  return cleaned;
}
