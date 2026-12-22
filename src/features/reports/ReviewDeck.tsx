"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/submit-button";
import { reviewOneAction } from "@/features/admin/actions";
import { cn } from "@/lib/cn";
import { fixMarksAction } from "./actions";
import { assetUrl, splitAssets } from "./assets";
import { CropPicture } from "./CropPicture";
import type { ReviewItem, ReviewPart } from "./review";

/** Cards this far ahead of the active one show their picture; the rest wait, so 20 PDFs don't load at once. */
const AHEAD = 2;
const BEHIND = 1;

const words = (s: string) => s.replace(/_/g, " ");

function detailText(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const text = Object.entries(details as Record<string, unknown>)
    .filter(([, v]) => v !== null && typeof v !== "object")
    .map(([k, v]) => `${words(k)}: ${String(v)}`)
    .join(" · ");
  return text ? text.slice(0, 300) : null;
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/**
 * One page of waiting questions, picture inline. Keys (when you're not typing): j / ↓ next, k / ↑ back, a approve,
 * r reject, m fix the marks. A decided card leaves the list and the next one takes over.
 */
export function ReviewDeck({ initial, canReview, total }: { initial: ReviewItem[]; canReview: boolean; total: number }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [done, setDone] = useState(0);
  const [, startTransition] = useTransition();
  const refs = useRef(new Map<string, HTMLLIElement>());
  const marksRefs = useRef(new Map<string, HTMLInputElement>());

  const current = items[active];

  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(items.length - 1, to));
      setActive(next);
      const it = items[next];
      if (it) refs.current.get(it.id)?.scrollIntoView({ block: "start" });
    },
    [items],
  );

  const decide = useCallback(
    (decision: "approve" | "reject") => {
      if (!canReview || !current || busy) return;
      if (decision === "approve" && !current.approvable) {
        setNotice({ tone: "bad", text: "can't approve this one yet: its licence isn't cleared or it has no picture." });
        return;
      }
      const target = current;
      const index = active;
      setBusy(target.id);
      setNotice(null);
      startTransition(async () => {
        const res = await reviewOneAction({ questionId: target.id, decision });
        setBusy(null);
        if (!res.ok) return setNotice({ tone: "bad", text: res.message });
        setDone((n) => n + 1);
        const rest = items.filter((x) => x.id !== target.id);
        setItems(rest);
        setNotice({ tone: "ok", text: `${decision === "approve" ? "approved" : "rejected"} Q${target.number} · ${rest.length} left on this page` });
        if (rest.length === 0) return router.refresh();
        const nextIndex = Math.min(index, rest.length - 1);
        setActive(nextIndex);
        requestAnimationFrame(() => refs.current.get(rest[nextIndex]!.id)?.scrollIntoView({ block: "start" }));
      });
    },
    [active, busy, canReview, current, items, router],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      switch (e.key) {
        case "j":
        case "ArrowDown":
        case "n":
          e.preventDefault();
          return go(active + 1);
        case "k":
        case "ArrowUp":
        case "p":
          e.preventDefault();
          return go(active - 1);
        case "a":
          e.preventDefault();
          return decide("approve");
        case "r":
          e.preventDefault();
          return decide("reject");
        case "m": {
          const first = current ? marksRefs.current.get(current.id) : null;
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, current, decide, go]);

  function savedMarks(id: string, parts: ReviewPart[]) {
    setItems((list) => list.map((x) => (x.id === id ? { ...x, parts, marks: parts.reduce((a, p) => a + p.marks, 0) } : x)));
  }

  if (items.length === 0) {
    return (
      <div className="mt-4 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">
        <p>{total === 0 ? "nothing waiting with this filter 🎉" : "that was the whole page 🎉"}</p>
        {total > 0 ? (
          <button type="button" onClick={() => router.refresh()} className="mt-4 h-10 rounded-full border border-white/20 px-5 text-sm font-semibold hover:bg-white/10">
            load the next ones
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-4">
      <div className="sticky top-16 z-10 -mx-1 mb-3 rounded-2xl border border-white/10 bg-black/85 px-4 py-2.5 text-[13px] text-white/65 backdrop-blur" aria-label="keyboard shortcuts">
        <span className="font-semibold text-white/85">keys:</span>{" "}
        {[
          ["j", "next"],
          ["k", "back"],
          ...(canReview ? [["a", "approve"], ["r", "reject"], ["m", "marks"]] : []),
        ].map(([k, label]) => (
          <span key={k} className="mr-3 inline-flex items-center gap-1">
            <kbd className="rounded-md border border-white/25 bg-white/10 px-1.5 font-mono text-[12px] text-white">{k}</kbd> {label}
          </span>
        ))}
        <span className="text-white/45">· {done} decided here</span>
      </div>
      <p role="status" aria-live="polite" className={cn("mb-3 min-h-5 text-sm", notice?.tone === "bad" ? "text-danger" : "font-semibold text-success")}>
        {notice?.text}
      </p>

      <ol aria-label="questions waiting for review" className="space-y-4">
        {items.map((q, i) => {
          const isActive = i === active;
          const near = i >= active - BEHIND && i <= active + AHEAD;
          const { pictures, markScheme } = splitAssets(q.assets);
          return (
            <li
              key={q.id}
              ref={(el) => {
                if (el) refs.current.set(q.id, el);
                else refs.current.delete(q.id);
              }}
              aria-current={isActive ? "true" : undefined}
              onClickCapture={() => !isActive && setActive(i)}
              className={cn(
                "scroll-mt-32 rounded-3xl border bg-[#0d0d0d] p-5 transition-colors sm:p-6",
                isActive ? "border-[var(--color-c6)] shadow-[0_0_0_1px_var(--color-c6)]" : "border-white/10",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="label text-white/45">{[q.board, q.subject, q.syllabus].filter(Boolean).join(" · ") || "unknown syllabus"}</p>
                  <p className="mt-1 text-lg font-semibold">
                    {q.paper || "no paper"} · Q{q.number}
                  </p>
                  {q.file ? <p className="break-all text-sm text-white/50">from {q.file}</p> : null}
                </div>
                <p className="font-display text-3xl font-extrabold tracking-[-0.04em]">
                  {q.marks} <span className="text-base font-normal text-white/50">marks</span>
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={q.approvable ? "success" : "warn"}>licence: {words(q.licence)}</Badge>
                {q.confidence !== null ? <Badge>confidence {Math.round(q.confidence * 100)}%</Badge> : null}
                {q.reporters > 0 ? <Badge tone="danger">{q.reporters} reported it</Badge> : null}
                {!pictures.length ? <Badge tone="warn">no picture</Badge> : null}
              </div>

              <div className="mt-3">
                <p className="label text-white/45">why it&apos;s here</p>
                {q.reasons.length === 0 ? (
                  <p className="mt-1 text-sm text-white/60">no reason recorded.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-sm text-white/80">
                    {q.reasons.map((r, ri) => (
                      <li key={ri}>
                        • {words(r.reason)}
                        {r.confidence !== null ? ` (${Math.round(r.confidence * 100)}%)` : ""}
                        {detailText(r.details) ? <span className="text-white/50"> · {detailText(r.details)}</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4 space-y-3">
                {pictures.length === 0 ? (
                  <p className="text-sm text-warn">⚠️ no crop file. it can&apos;t be printed until one is added.</p>
                ) : near ? (
                  pictures.map((a) => <CropPicture key={a.path} asset={a} title={`question ${q.number}, ${q.paper}`} />)
                ) : (
                  <button type="button" onClick={() => setActive(i)} className="grid h-32 w-full place-items-center rounded-xl border border-dashed border-white/15 text-sm text-white/50 hover:bg-white/5">
                    picture loads when you get here
                  </button>
                )}
                {markScheme ? (
                  <a href={assetUrl(markScheme.path)} target="_blank" rel="noreferrer" className="inline-block rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/10">
                    mark scheme ↗<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </div>

              {canReview ? (
                <MarksFix
                  item={q}
                  registerFirst={(el) => {
                    if (el) marksRefs.current.set(q.id, el);
                    else marksRefs.current.delete(q.id);
                  }}
                  onSaved={(parts) => savedMarks(q.id, parts)}
                />
              ) : null}

              {canReview ? (
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-5">
                  <button
                    type="button"
                    disabled={!q.approvable || busy !== null}
                    onClick={() => {
                      setActive(i);
                      if (isActive) decide("approve");
                      else setNotice({ tone: "ok", text: "selected. press approve again." });
                    }}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-black transition-colors hover:bg-accent-ink disabled:opacity-45"
                  >
                    {busy === q.id ? <Spinner /> : null} approve ✅ <kbd className="hidden rounded border border-black/30 px-1 font-mono text-[11px] sm:inline">a</kbd>
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setActive(i);
                      if (isActive) decide("reject");
                      else setNotice({ tone: "ok", text: "selected. press reject again." });
                    }}
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-white/25 px-5 text-sm font-semibold hover:bg-white/10 disabled:opacity-45"
                  >
                    reject <kbd className="hidden rounded border border-white/30 px-1 font-mono text-[11px] sm:inline">r</kbd>
                  </button>
                  {!q.approvable ? (
                    <p className="basis-full text-[13px] text-warn">approve is off: the licence must be cleared and it needs a picture.</p>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Fix the marks of a question without leaving the card. Saves part by part; the total follows. */
function MarksFix({ item, onSaved, registerFirst }: { item: ReviewItem; onSaved: (parts: ReviewPart[]) => void; registerFirst: (el: HTMLInputElement | null) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(item.parts.map((p) => [p.id, String(p.marks)])));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  if (item.parts.length === 0) return null;
  const changed = item.parts.filter((p) => values[p.id] !== String(p.marks));
  const sum = item.parts.reduce((a, p) => a + (Number(values[p.id]) || 0), 0);

  function save() {
    setMsg(null);
    const fd = new FormData();
    fd.set("question_id", item.id);
    for (const p of changed) fd.set(`part:${p.id}`, values[p.id] ?? "");
    start(async () => {
      const res = await fixMarksAction({}, fd);
      if (res.error) return setMsg({ tone: "bad", text: res.error });
      onSaved(item.parts.map((p) => ({ ...p, marks: Number(values[p.id]) })));
      setMsg({ tone: "ok", text: res.message ?? "saved ✅" });
    });
  }

  return (
    <fieldset className="mt-4 rounded-2xl border border-white/10 p-4" disabled={pending}>
      <legend className="label px-2 text-white/55">marks (fix them here)</legend>
      <div className="flex flex-wrap items-end gap-3">
        {item.parts.map((p, i) => (
          <label key={p.id} className="text-sm text-white/70">
            <span className="label mb-1 block text-white/50">{p.label}</span>
            <input
              ref={i === 0 ? registerFirst : undefined}
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              value={values[p.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
              className="h-10 w-20 rounded-xl border border-white/15 bg-white/[0.04] px-3 text-center text-[15px] tabular-nums text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15"
            />
          </label>
        ))}
        <p className="pb-2 text-sm text-white/55">= {sum} marks</p>
        <button
          type="button"
          onClick={save}
          disabled={changed.length === 0 || sum < 1}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-black hover:bg-white/85 disabled:opacity-40"
        >
          {pending ? <Spinner /> : null} save marks
        </button>
      </div>
      {msg ? (
        <p role={msg.tone === "bad" ? "alert" : "status"} className={cn("mt-2 text-[13px]", msg.tone === "bad" ? "text-danger" : "font-semibold text-success")}>
          {msg.text}
        </p>
      ) : null}
    </fieldset>
  );
}
