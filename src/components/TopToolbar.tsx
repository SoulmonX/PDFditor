import { Coffee, FolderOpen, Moon, Sun } from 'lucide-react';
import type { WorkspaceMode } from '../types/document';

const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/hardiksolanki';

interface TopToolbarProps {
  mode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  onOpenFileClick: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  activeFileName?: string;
}

const MODES: Array<{ id: WorkspaceMode; index: string; label: string; shortLabel: string }> = [
  { id: 'edit-pdf', index: '01', label: 'Edit PDF', shortLabel: 'Edit' },
  { id: 'pdf-to-word', index: '02', label: 'PDF → Word', shortLabel: '→ DOCX' },
  { id: 'word-to-pdf', index: '03', label: 'Word → PDF', shortLabel: '→ PDF' },
  { id: 'split-pdf', index: '04', label: 'Split PDF', shortLabel: 'Split' },
];

export function TopToolbar({
  mode,
  onModeChange,
  onOpenFileClick,
  darkMode,
  onToggleDarkMode,
  activeFileName,
}: TopToolbarProps) {
  return (
    <header className="flex h-15 shrink-0 items-center justify-between gap-3 border-b border-[#DDD6C7] bg-[#FBF9F4]/95 px-4 backdrop-blur-sm dark:border-[#2A2723] dark:bg-[#171614]/95">
      {/* Brand mark */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2.5">
          <svg
            viewBox="0 0 32 32"
            fill="none"
            className="h-8 w-8 shrink-0"
            aria-hidden="true"
          >
            <rect
              x="3"
              y="3"
              width="26"
              height="26"
              rx="6"
              className="fill-[#181715] dark:fill-[#F2EDE4]"
            />
            <path
              d="M10 9.5H18.5L22 13V22.5H10V9.5Z"
              className="stroke-[#FBF9F4] dark:stroke-[#171614]"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M18 9.5V13.5H22"
              className="stroke-[#FBF9F4] dark:stroke-[#171614]"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <circle cx="14.5" cy="17.5" r="2.2" className="fill-[#E04826] dark:fill-[#F25C3B]" />
          </svg>

          <div className="flex items-baseline gap-2">
            <span className="font-display text-2xl leading-none tracking-tight text-[#181715] dark:text-[#F2EDE4]">
              PDFditor
            </span>
            <span className="hidden font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#7A7265] sm:inline dark:text-[#9A9184]">
              Studio
            </span>
          </div>
        </div>

        {activeFileName && (
          <div className="hidden items-center gap-2 border-l border-[#DDD6C7] pl-3 lg:flex dark:border-[#2A2723]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#E04826] dark:bg-[#F25C3B]" />
            <span className="max-w-[200px] truncate font-mono text-xs text-[#595349] dark:text-[#BDB4A6]">
              {activeFileName}
            </span>
          </div>
        )}
      </div>

      {/* Numbered studio mode rail */}
      <nav
        aria-label="Workspace mode"
        className="flex items-center gap-1 rounded-full border border-[#DDD6C7] bg-[#F2ECE0] p-1 dark:border-[#2C2925] dark:bg-[#11100F]"
      >
        {MODES.map(({ id, index, label, shortLabel }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onModeChange(id)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                active
                  ? 'bg-[#181715] text-[#FBF9F4] shadow-sm dark:bg-[#F2EDE4] dark:text-[#151412]'
                  : 'text-[#5C564C] hover:text-[#181715] dark:text-[#9E9588] dark:hover:text-[#F2EDE4]'
              }`}
            >
              <span
                className={`font-mono text-[10px] ${
                  active
                    ? 'text-[#F25C3B] dark:text-[#E04826]'
                    : 'text-[#9B9284] dark:text-[#696259]'
                }`}
              >
                {index}
              </span>
              <span className="hidden sm:inline">{label}</span>
              <span className="sm:hidden">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Right actions */}
      <div className="flex items-center gap-2">
        <div
          className="hidden items-center gap-1.5 rounded-full border border-[#1D6F52]/25 bg-[#1D6F52]/8 px-2.5 py-1 font-mono text-[11px] font-medium text-[#1D6F52] xl:flex dark:border-[#41B883]/25 dark:bg-[#41B883]/10 dark:text-[#6EE7B7]"
          title="All files stay in your browser memory — zero uploads."
        >
          <span className="h-1.5 w-1.5 rounded-full bg-[#1D6F52] dark:bg-[#6EE7B7]" />
          LOCAL · 0 KB SENT
        </div>

        <a
          href={BUY_ME_A_COFFEE_URL}
          target="_blank"
          rel="noopener noreferrer"
          title="Support PDFditor on Buy Me a Coffee"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D97706]/35 bg-[#FEF3C7]/75 px-3 text-xs font-semibold text-[#92400E] transition-colors hover:border-[#D97706] hover:bg-[#FDE68A] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/12 dark:text-[#FCD34D] dark:hover:border-[#F59E0B] dark:hover:bg-[#F59E0B]/20"
        >
          <Coffee className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden md:inline">Buy me a coffee</span>
        </a>

        <button
          type="button"
          onClick={onOpenFileClick}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#E04826] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#C93C1D] dark:bg-[#F25C3B] dark:hover:bg-[#E04826]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>Open</span>
        </button>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle color theme"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-[#DDD6C7] bg-[#FBF9F4] text-[#4C473F] transition-colors hover:border-[#181715] hover:text-[#181715] dark:border-[#2E2A26] dark:bg-[#1E1C1A] dark:text-[#BDB4A6] dark:hover:border-[#F2EDE4] dark:hover:text-[#F2EDE4]"
        >
          {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </div>
    </header>
  );
}
