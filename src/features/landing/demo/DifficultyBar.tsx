import { DIFFS, type DemoPaper, type Diff } from "../demoBank";

const COLOR: Record<Diff, string> = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" };

/**
 * Two stacked bars: the easy/medium/hard split the vibe asked for, and the split
 * the paper actually got. Both are drawn against the requested total, so any
 * shortfall shows up as a hatched gap rather than being hidden.
 */
export function DifficultyBar({ paper }: { paper: DemoPaper }) {
  const scale = Math.max(1, paper.target);
  const missing = paper.target - paper.total;
  return (
    <div className="space-y-2.5">
      <Row label="asked" split={paper.requested} scale={scale} />
      <Row label="got" split={paper.achieved} scale={scale} missing={missing} />
      <ul className="label flex flex-wrap gap-x-4 gap-y-1 pt-1 text-white/55">
        {DIFFS.map((d) => (
          <li key={d} className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: COLOR[d] }} />
            {d} <span className="tabular-nums text-white/85">{paper.achieved[d]}</span>
            <span className="tabular-nums text-white/40">/{paper.requested[d]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ label, split, scale, missing = 0 }: { label: string; split: Record<Diff, number>; scale: number; missing?: number }) {
  const summary = DIFFS.map((d) => `${d} ${split[d]}`).join(", ");
  return (
    <div className="grid grid-cols-[3.2rem_1fr] items-center gap-3">
      <span className="label text-white/50">{label}</span>
      <div role="img" aria-label={`${label}: ${summary} marks${missing > 0 ? `, ${missing} short` : ""}`} className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]">
        {DIFFS.map((d) => (
          <span
            key={d}
            className="h-full transition-[width] duration-500 ease-out [&:not(:last-child)]:border-r [&:not(:last-child)]:border-black/40"
            style={{ width: `${(split[d] / scale) * 100}%`, background: COLOR[d] }}
          />
        ))}
        {missing > 0 ? (
          <span
            className="h-full transition-[width] duration-500 ease-out"
            style={{ width: `${(missing / scale) * 100}%`, background: "repeating-linear-gradient(135deg, rgb(255 255 255 / 0.28) 0 3px, transparent 3px 7px)" }}
          />
        ) : null}
      </div>
    </div>
  );
}
