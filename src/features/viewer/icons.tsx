import type { ReactNode } from "react";

const PATHS = {
  report: <path d="M4 17V3.5h10l-2 3.5 2 3.5H4" />,
  grades: <path d="M3.5 16.5h13M5.5 13.5v-3M10 13.5v-9M14.5 13.5V8" />,
  mock: <><circle cx="10" cy="11" r="6" /><path d="M10 8v3l2 1.5M8 2.5h4" /></>,
  done: <circle cx="10" cy="10" r="6.5" />,
  doneOn: <><circle cx="10" cy="10" r="7.3" fill="currentColor" stroke="none" /><path d="M6.8 10.2l2.2 2.2 4.2-4.6" className="stroke-[var(--tick,#fff)]" strokeWidth="1.9" /></>,
  annotate: <path d="M3.5 16.5l.8-3.6L13 4.2a1.7 1.7 0 0 1 2.4 0l.4.4a1.7 1.7 0 0 1 0 2.4l-8.7 8.7z" />,
  split: <><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M10 4v12" /></>,
  bookmark: <path d="M5.5 3.5h9v13L10 13l-4.5 3.5z" />,
  bookmarkOn: <path d="M5.5 3.5h9v13L10 13l-4.5 3.5z" fill="currentColor" />,
  fullscreen: <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />,
  shrink: <path d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4" />,
  more: <path d="M4.5 10h.01M10 10h.01M15.5 10h.01" strokeWidth="2.6" />,
  download: <path d="M10 3.5v9m-3.5-3.5L10 12.5 13.5 9M4 16.5h12" />,
  print: <path d="M6 7.5v-4h8v4M6 14H3.5V7.5h13V14H14M6 11.5h8v5H6z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-[18px]" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
