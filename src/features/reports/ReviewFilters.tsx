import Link from "next/link";
import { cn } from "@/lib/cn";
import { PaperSelect } from "./PaperSelect";
import { reasonWords, reviewHref, sortedFirst, type Facet, type Facets, type ReviewFilter } from "./review";

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
        on ? "border-white bg-white text-black" : "border-white/15 text-white/75 hover:border-white/40 hover:text-white",
      )}
    >
      {children}
    </Link>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="label mb-1.5 text-white/50">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

const Count = ({ n }: { n: number }) => <span className="font-mono text-[11px] opacity-60">{n.toLocaleString("en-GB")}</span>;

/** Board, subject, paper and reason filters. Every chip is a link, so the view is in the address and the back button works. */
export function ReviewFilters({ facets, filter }: { facets: Facets; filter: ReviewFilter }) {
  const facetRow = (key: "board" | "subject", all: string, list: Facet[]) => (
    <Row label={key}>
      <Chip href={reviewHref({ ...filter, [key]: undefined, paper: undefined })} on={!filter[key]}>
        {all}
      </Chip>
      {list.map((f) => (
        <Chip key={f.id} href={reviewHref({ ...filter, [key]: f.id, paper: undefined })} on={filter[key] === f.id}>
          {f.name.toLowerCase()} <Count n={f.n} />
        </Chip>
      ))}
    </Row>
  );
  const anyFilter = Boolean(filter.board || filter.subject || filter.paper || filter.reason);
  return (
    <div className="space-y-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5">
      {facets.boards.length > 1 || filter.board ? facetRow("board", "all boards", facets.boards) : null}
      {facetRow("subject", "all subjects", facets.subjects)}
      <PaperSelect papers={facets.papers} filter={filter} />
      <Row label="why it's here">
        <Chip href={reviewHref({ ...filter, reason: undefined })} on={!filter.reason}>
          any reason
        </Chip>
        {sortedFirst(facets.reasons).map((r) => (
          <Chip key={r.reason} href={reviewHref({ ...filter, reason: r.reason })} on={filter.reason === r.reason}>
            {reasonWords(r.reason)} <Count n={r.n} />
          </Chip>
        ))}
        {filter.reason && !facets.reasons.some((r) => r.reason === filter.reason) ? (
          <Chip href={reviewHref(filter)} on>
            {reasonWords(filter.reason)} <Count n={0} />
          </Chip>
        ) : null}
      </Row>
      {anyFilter ? (
        <Link href="/admin/review" className="inline-block text-sm text-c6 underline-offset-4 hover:underline">
          clear all filters
        </Link>
      ) : null}
    </div>
  );
}
