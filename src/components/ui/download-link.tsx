"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { Spinner } from "./submit-button";

/**
 * A link to a PDF the server has to build first. The browser shows nothing for those seconds, so the link says
 * it is working. It goes back to its own words after a while: a download gives the page no "done".
 */
export function DownloadLink({ children, onClick, ...props }: ComponentProps<"a">) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), 8000);
    return () => clearTimeout(t);
  }, [busy]);

  return (
    <a
      {...props}
      aria-busy={busy || undefined}
      onClick={(e) => {
        if (busy) return e.preventDefault(); // one build is enough
        setBusy(true);
        onClick?.(e);
      }}
    >
      {busy ? (
        <span role="status" className="inline-flex items-center gap-2">
          <Spinner /> making pdf…
        </span>
      ) : (
        children
      )}
    </a>
  );
}
