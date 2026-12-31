import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { EditorShell } from './components/EditorShell';
import { TopToolbar } from './components/TopToolbar';
import type { LoadedDocument, WorkspaceMode } from './types/document';
import { getExpectedKinds, validateLocalFile } from './utils/fileValidation';

export default function App() {
  const [mode, setMode] = useState<WorkspaceMode>('edit-pdf');
  const [document, setDocument] = useState<LoadedDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const handleModeChange = (nextMode: WorkspaceMode) => {
    setMode(nextMode);
    setError(null);
    if (document && !getExpectedKinds(nextMode).includes(document.kind)) {
      setDocument(null);
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    const result = await validateLocalFile(file, getExpectedKinds(mode));
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setDocument({
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      kind: result.kind,
      lastModified: file.lastModified,
      bytes: new Uint8Array(result.buffer),
      revision: 1,
      isModified: false,
    });
  };

  const handleUpdateDocumentBytes = (nextBytes: Uint8Array) => {
    setDocument((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        bytes: nextBytes,
        size: nextBytes.byteLength,
        revision: prev.revision + 1,
        isModified: true,
      };
    });
  };

  const handleConvertToCanvasPdf = (pdfBytes: Uint8Array) => {
    setMode('edit-pdf');
    setDocument((prev) => {
      const baseName = (prev?.name ?? 'document').replace(/\.(pdf|docx)$/i, '');
      return {
        id: prev?.id ?? crypto.randomUUID(),
        name: `${baseName}.pdf`,
        size: pdfBytes.byteLength,
        kind: 'pdf',
        lastModified: Date.now(),
        bytes: pdfBytes,
        revision: (prev?.revision ?? 0) + 1,
        isModified: true,
      };
    });
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleFileSelected(file);
    }
    event.target.value = '';
  };

  const acceptAttribute = mode === 'word-to-pdf' ? '.docx' : '.pdf';

  return (
    <div className="flex h-full flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptAttribute}
        onChange={handleInputChange}
        className="hidden"
      />

      <TopToolbar
        mode={mode}
        onModeChange={handleModeChange}
        onOpenFileClick={() => fileInputRef.current?.click()}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        activeFileName={document?.name}
      />

      <EditorShell
        mode={mode}
        document={document}
        error={error}
        onFileSelected={(file) => void handleFileSelected(file)}
        onOpenFileClick={() => fileInputRef.current?.click()}
        onClearDocument={() => {
          setDocument(null);
          setError(null);
        }}
        onUpdateDocumentBytes={handleUpdateDocumentBytes}
        onConvertToCanvasPdf={handleConvertToCanvasPdf}
      />
    </div>
  );
}
