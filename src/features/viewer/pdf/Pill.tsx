import { nextStep, percent } from "./geometry";

type Props = {
  label: string;
  scale: number;
  fitted: boolean;
  page: number;
  total: number;
  onIn(): void;
  onOut(): void;
  onFit(): void;
};

const button =
  "grid h-9 min-w-9 place-items-center rounded-full text-ink-2 transition-colors duration-150 hover:bg-white/10 hover:text-ink focus-visible:rounded-full focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-35 max-md:h-11 max-md:min-w-11 pointer-coarse:h-11 pointer-coarse:min-w-11";

/** The small floating control of a pane: zoom, and which page this is. */
export function Pill({ label, scale, fitted, page, total, onIn, onOut, onFit }: Props) {
  return (
    <div
      role="group"
      aria-label={`${label}: zoom and page`}
      className="absolute left-5 top-5 z-10 flex select-none items-center rounded-full border border-line-strong bg-surface font-mono text-xs tabular @max-[480px]:left-3 @max-[480px]:top-3"
    >
      <button type="button" className={button} onClick={onOut} disabled={nextStep(scale, -1) === scale} title="zoom out (-)" aria-label="zoom out">
        <Icon d="M3 8h10" />
      </button>
      <button type="button" className={`${button} w-12`} onClick={onFit} title="fit to width" aria-label={`zoom ${percent(scale)}%${fitted ? ", fitted to width" : ". fit to width"}`}>
        {percent(scale)}%
      </button>
      <button type="button" className={button} onClick={onIn} disabled={nextStep(scale, 1) === scale} title="zoom in (+)" aria-label="zoom in">
        <Icon d="M3 8h10M8 3v10" />
      </button>
      <span aria-hidden="true" className="mx-1 h-4 w-px bg-line-strong" />
      <span className="whitespace-nowrap pl-2 pr-4">
        <span className="sr-only">
          page {page} of {total}
        </span>
        <span aria-hidden="true">
          {page}
          <span className="text-muted"> / {total}</span>
        </span>
      </span>
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
