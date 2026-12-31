# PDFditor — Development Roadmap & Verification Checklist

A 100% browser-local PDF editor, Word (`.docx`) ↔ PDF converter, lossless visual PDF splitter, and local-OCR COA auto-splitter hosted on Cloudflare Pages (zero server uploads, static bundle).

## Browser-Local Stack

| Capability | Library | Key Architectural Note |
| :--- | :--- | :--- |
| App & Styling | Vite 6 + React 19 + TypeScript 5.7 + Tailwind CSS v4 | Editorial Print Studio UI; builds to static assets (`dist/`) with zero server runtime. |
| PDF Viewer | `pdfjs-dist` v5 (local Web Worker) | Renders crisp HiDPI canvas pages and extracts text coordinates locally with zero CDN calls. |
| PDF Editing & Lossless Split | `pdf-lib` | Overlays text/images/shapes, flattens edits, and splits pages via lossless `copyPages`. |
| Unified Document Mode & PDF ↔ Word | `pdfjs-dist` + `docx` + `mammoth` | Reflowable "Edit Like Word" editor with one-click `.DOCX` and selectable-text `.PDF` export. |
| Batch ZIP Packaging | `jszip` (lazy-loaded, `STORE` mode) | Bundles split PDFs locally into Windows Explorer–compatible `.zip` archives. |
| Local COA Auto-Split OCR | `tesseract.js` v7 + `@tesseract.js-data/eng` | Self-hosted in `public/ocr/` (worker, WASM cores, 2.82 MB LSTM model); zero CDN calls. |
| Hosting | Cloudflare Pages | Static hosting with `public/_redirects` + `public/_headers` (strict privacy CSP, < 25 MiB per file). |

## Development Phases & Verification Checkpoints

### Phase 1: Project Scaffold & Editorial Print Studio Shell
- [x] **P1-1:** Dev server (`npm run dev`) starts cleanly and renders the Editorial Print Studio shell (light/dark themes, dot-grid drafting mat, crop marks).
- [x] **P1-2:** Production build (`npm run build`) produces `dist/` with zero TypeScript or bundler errors.
- [x] **P1-3:** Drag-and-drop and file picker validate `.pdf` / `.docx` magic bytes and handle invalid files gracefully.

### Phase 2: Client-Side PDF Viewer & Page Manager
- [x] **P2-1:** PDF.js worker loads locally with zero CDN calls (`pdf.worker.min.mjs` bundled into `dist/assets/`).
- [x] **P2-2:** Multi-page PDF renders crisply with lazy loading, zoom (`50%`–`200%` + FIT), and HiDPI scaling.
- [x] **P2-3:** Page operations (drag-to-reorder, rotate 90°, delete, merge PDF) persist accurately on export.

### Phase 3: Interactive PDF Editor
- [x] **P3-1:** Zoom-invariant normalized (`0..1`) overlays: Text Boxes (Sans/Serif/Mono + Bold/Italic + size + color), Whiteout Patches, Freehand Draw/Signatures, Highlights, Rectangles, and PNG/JPEG Image Stamping.
- [x] **P3-2:** 50-step Undo/Redo history (`Ctrl+Z` / `Ctrl+Y` / `Delete` / `Escape`) and rotation-aware `pdf-lib` flattened export.

### Phases 4 & 5: Unified Document Mode ("Edit Like Word") & PDF ↔ Word (`.docx`)
- [x] **P4-1:** PDF → reflowable Document Mode preserves reading order, headings, bold/italic, bullet lists, and paragraphs; exports clean `.docx`.
- [x] **P4-2:** Scanned/image-only PDFs are detected and display a clear notice instead of silently outputting blank documents.
- [x] **P5-1:** `.docx` import via `mammoth` renders editable headings, paragraphs, lists, bold/italic/underline, and exports clean paginated `.pdf` or hands off to Canvas.

### Feature 4: Lossless Visual PDF Splitter & Auto-Detect (COA)
- [x] **S1-1:** Ordered page strip with clickable scissor (`✂`) cuts between every page, color-coded Part badges, Cut Every Page / Clear Cuts, and lossless `pdf-lib` extraction.
- [x] **S1-2:** Compact Fit-to-Preview single-page zoom loupe modal (`←` / `→` flip, `ESC` close, `FIT` + manual zoom, Cut Before / Cut After).
- [x] **S1-3:** Per-part PDF download, inline-editable `.pdf` filenames, and Windows-native `STORE`-mode `.ZIP` download.
- [x] **S1-4:** Two-tier **Auto-Detect (COA)** scanner (native text layer + cropped-strip local Tesseract OCR in `public/ocr/`), self-healing `Page X of Y` sequence solver, amber review flags with `Inspect Next`, and optional Page 1 Batch/Lot auto-naming.

### Phase 6: Performance, Privacy Audit & Cloudflare Pages Launch
- [x] **P6-1:** Code-split heavy vendor libraries (`vendor-pdfjs`, `vendor-pdflib`, `vendor-ui`) and lazy-load `docx`, `mammoth`, `jszip`, and `coaScanner`/`tesseract.js`.
- [x] **P6-2:** Verified zero external file uploads or CDN processing calls; added `public/_headers` with strict `connect-src 'self' blob: data:` CSP and immutable caching for `/assets/*` and `/ocr/*`.
- [x] **P6-3:** Audited every file in `dist/` (including `dist/ocr/`) to confirm all assets are strictly under Cloudflare Pages' **25 MiB** per-file limit.
- [ ] **P6-4:** Deploy to Cloudflare Pages (`npm run build`, output directory `dist`) and run final live smoke test on `*.pages.dev`.
