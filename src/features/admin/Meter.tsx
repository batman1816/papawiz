import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format-date";

/** Used vs a free-plan limit. The fill colour carries severity: fine, getting full, nearly full. */
export function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const level = pct >= 90 ? "danger" : pct >= 70 ? "warn" : "ok";
  const fill = { ok: "bg-c2", warn: "bg-c1", danger: "bg-c3" }[level];
  const track = { ok: "bg-c2/15", warn: "bg-c1/15", danger: "bg-c3/15" }[level];
  const word = { ok: "plenty of room", warn: "getting full", danger: "nearly full" }[level];
  const shown = pct > 0 && pct < 1 ? "<1" : Math.round(pct).toString();
  return (
    <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-white/60">{label}</p>
        <p className="text-sm font-semibold text-white">{shown}%</p>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular text-white">
        {formatBytes(used)} <span className="text-base font-normal text-white/50">of {formatBytes(limit)}</span>
      </p>
      <div
        role="meter"
        aria-label={`${label}: ${formatBytes(used)} of ${formatBytes(limit)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className={cn("mt-4 h-2 w-full overflow-hidden rounded-full", track)}
      >
        <div className={cn("h-full rounded-full", fill)} style={{ width: `${Math.max(pct, pct > 0 ? 1 : 0)}%` }} />
      </div>
      <p className="mt-2 text-[13px] text-white/50">
        {level === "ok" ? "✅" : "⚠️"} {word}
      </p>
    </div>
  );
}

/** One number with a label and a coloured identity dot (the number stays white). */
export function StatTile({
  label,
  value,
  dot,
  href,
  hint,
}: {
  label: string;
  value: number | null | undefined;
  dot: string;
  href?: string;
  hint?: string;
}) {
  const body = (
    <>
      <p className="flex items-center gap-2 text-sm text-white/60">
        <span className={cn("size-2 rounded-full", dot)} aria-hidden="true" />
        {label}
      </p>
      <p className="mt-2 font-display text-5xl font-extrabold tabular tracking-[-0.04em] text-white">{compact(value ?? 0)}</p>
      {hint ? <p className="mt-1 text-[13px] text-white/45">{hint}</p> : null}
    </>
  );
  const box = "block rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6";
  return href ? (
    <Link href={href} className={cn(box, "transition-colors hover:border-white/25 hover:bg-white/[0.04]")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

function compact(n: number): string {
  if (n < 10_000) return n.toLocaleString("en-IN");
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
