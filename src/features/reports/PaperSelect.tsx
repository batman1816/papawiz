"use client";

import { useRouter } from "next/navigation";
import { reviewHref, type PaperFacet, type ReviewFilter } from "./review";

/** Pick one paper to look at it whole (and approve or reject it as a paper). */
export function PaperSelect({ papers, filter }: { papers: PaperFacet[]; filter: ReviewFilter }) {
  const router = useRouter();
  return (
    <div>
      <label htmlFor="paper-pick" className="label mb-1.5 block text-white/50">
        paper
      </label>
      <select
        id="paper-pick"
        value={filter.paper ?? ""}
        onChange={(e) => router.push(reviewHref({ ...filter, paper: e.target.value || undefined }))}
        className="h-11 w-full max-w-md rounded-xl border border-white/15 bg-[#0d0d0d] px-3 text-sm text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
      >
        <option value="">all papers ({papers.length})</option>
        {papers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label} · {p.n}
          </option>
        ))}
        {filter.paper && !papers.some((p) => p.id === filter.paper) ? <option value={filter.paper}>this paper (0 waiting)</option> : null}
      </select>
    </div>
  );
}
