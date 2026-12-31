export interface DocxConversionResult {
  html: string;
  warnings: string[];
}

/**
 * Parses a local .docx binary into clean semantic HTML (headings, paragraphs,
 * bold/italic, lists, and tables) using mammoth in browser memory.
 */
export async function convertDocxToEditableHtml(
  bytes: Uint8Array,
): Promise<DocxConversionResult> {
  const mammothModule = await import('mammoth');
  const mammoth = mammothModule.default ?? mammothModule;

  // Mammoth expects a clean ArrayBuffer slice
  const arrayBuffer = bytes.slice().buffer;
  const result = await mammoth.convertToHtml({ arrayBuffer });

  const warnings = (result.messages ?? [])
    .filter((m) => m.type === 'warning')
    .map((m) => m.message);

  const html =
    result.value && result.value.trim().length > 0
      ? result.value
      : '<p><em>This Word document appears to be empty.</em></p>';

  return { html, warnings };
}
