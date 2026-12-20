"use client";

import { useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { deletePaper, duplicatePaper, replaceQuestion, rerollUnlocked, savePaperEdits, type EditResponse } from "./actions";
import { DEFAULT_INSTRUCTIONS, difficultyLabel, typeLabel } from "./format";
import type { PaperView, PaperViewItem } from "./view";

const DIFF_COLORS: Record<string, string> = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" };
const inputCls =
  "w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15";

export function Editor({ initial, isNew }: { initial: PaperView; isNew: boolean }) {
  const [view, setView] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [duration, setDuration] = useState(String(initial.durationMinutes ?? 60));
  const [instructions, setInstructions] = useState(initial.customInstructions ? initial.instructions.join("\n") : "");
  const [message, setMessage] = useState<string | null>(isNew ? "paper's ready 🎉 check it, swap anything you don't like, then download." : null);
  const [error, setError] = useState<string | null>(null);
  const [avoid, setAvoid] = useState<string[]>([]);
  const [previewKey, setPreviewKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  const id = view.id;
  const total = view.items.reduce((a, i) => a + i.marks, 0);
  const target = view.targetMarks ?? total;
  const diff = total - target;

  function run(op: () => Promise<EditResponse>, busy: string | null = null) {
    setBusyId(busy);
    start(async () => {
      const res = await op();
      if (res.ok) {
        setView(res.view);
        setError(null);
        setMessage(res.message ?? "saved ✓");
        setPreviewKey((k) => k + 1);
      } else {
        setError(res.message);
      }
      setBusyId(null);
    });
  }

  function save(items: PaperViewItem[], fields?: { title?: string; duration?: string; instructions?: string }) {
    const minutes = Math.round(Number(fields?.duration ?? duration));
    const t = (fields?.title ?? title).trim();
    if (!t) return setError("give your paper a name.");
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 480) return setError("time must be between 5 and 480 minutes.");
    setView((v) => ({ ...v, items: items.map((it, i) => ({ ...it, number: i + 1 })) }));
    run(() =>
      savePaperEdits(id, {
        title: t,
        durationMinutes: minutes,
        instructions: (fields?.instructions ?? instructions).split("\n"),
        items: items.map((i) => ({ questionId: i.questionId, locked: i.locked })),
      }),
    );
  }

  const move = (from: number, to: number) => {
    const items = [...view.items];
    const [it] = items.splice(from, 1);
    items.splice(to, 0, it!);
    save(items);
  };

  const pdf = (copy: "student" | "teacher", download: boolean) => `/papers/${id}/pdf?copy=${copy}${download ? "&download=1" : ""}`;
  const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5">
          <div>
            <p className="label text-white/45">total vs target</p>
            <p className="font-display text-5xl font-extrabold tabular-nums tracking-[-0.04em]">
              {total}
              <span className="text-white/35">/{target}</span>
            </p>
            <p className={cn("label mt-1", diff === 0 ? "text-[var(--color-c2)]" : diff < 0 ? "text-[var(--color-c1)]" : "text-[var(--color-c3)]")}>
              {diff === 0 ? "on target ✓" : diff < 0 ? `${-diff} under` : `${diff} over`} · {view.items.length} questions
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={pdf("student", true)} className={cn(btn, "h-11 bg-[var(--color-c6)] px-5 text-sm text-black hover:bg-[var(--color-accent-ink)]")}>
              download student paper
            </a>
            <a href={pdf("teacher", true)} className={cn(btn, "h-11 border border-white/20 px-5 text-sm hover:bg-white/10")}>
              download teacher copy
            </a>
          </div>
        </div>

        <div aria-live="polite" className="min-h-0">
          {error ? (
            <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{error}</p>
          ) : message ? (
            <p className="rounded-2xl border border-[var(--color-c2)]/30 bg-[var(--color-c2)]/10 px-4 py-3 text-sm text-[var(--color-c2)]">{message}</p>
          ) : null}
        </div>

        {view.notes.length > 0 ? (
          <div className="rounded-2xl border border-[var(--color-c1)]/30 bg-[var(--color-c1)]/[0.06] px-4 py-3 text-sm text-white/80">
            <p className="font-semibold text-[var(--color-c1)]">heads up: the mix isn&apos;t exactly what you asked for</p>
            <ul className="mt-1 list-disc pl-5">{view.notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>
          </div>
        ) : null}

        <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">questions</h2>
            <button type="button" disabled={pending} onClick={() => run(() => rerollUnlocked(id), "reroll")} className={cn(btn, "h-10 bg-[var(--color-c2)] px-4 text-sm text-black hover:-translate-y-0.5")}>
              {busyId === "reroll" ? <Spinner /> : <span aria-hidden="true">🎲</span>} reroll unlocked
            </button>
          </div>
          <p className="mt-1 text-sm text-white/50">🔒 lock the ones you love, reroll the rest. swap finds a similar question.</p>
          <ol className="mt-5 space-y-3">
            {view.items.map((it, i) => (
              <li key={it.questionId} className={cn("rounded-2xl border p-4", it.locked ? "border-[var(--color-c4)]/60 bg-[var(--color-c4)]/[0.06]" : "border-white/10")}>
                <div className="flex items-start gap-3">
                  <span className="font-display text-3xl font-extrabold leading-none tracking-[-0.04em] text-white/90">{it.number}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-semibold">[{it.marks}]</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full" style={{ background: DIFF_COLORS[it.difficulty ?? ""] ?? "#666" }} aria-hidden="true" />
                        {difficultyLabel(it.difficulty)}
                      </span>
                      <span className="text-white/60">{typeLabel(it.type)}</span>
                      {it.topic ? <span className="text-white/60">{it.topic.toLowerCase()}</span> : null}
                    </p>
                    <p className="mt-1 font-mono text-xs text-white/45">{it.source}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <IconBtn label={`move question ${it.number} up`} disabled={pending || i === 0} onClick={() => move(i, i - 1)}>↑</IconBtn>
                  <IconBtn label={`move question ${it.number} down`} disabled={pending || i === view.items.length - 1} onClick={() => move(i, i + 1)}>↓</IconBtn>
                  <button type="button" aria-pressed={it.locked} disabled={pending} onClick={() => save(view.items.map((x) => (x.questionId === it.questionId ? { ...x, locked: !x.locked } : x)))} className={cn(btn, "h-9 px-3 text-sm", it.locked ? "bg-[var(--color-c4)] text-black" : "bg-white/5 hover:bg-white/10")}>
                    {it.locked ? "🔒 locked" : "🔓 lock"}
                  </button>
                  <button
                    type="button"
                    disabled={pending || it.locked}
                    onClick={() => {
                      setAvoid((a) => [...a, it.questionId].slice(-150));
                      run(() => replaceQuestion(id, { questionId: it.questionId, avoid: [...avoid, it.questionId].slice(-150) }), it.questionId);
                    }}
                    className={cn(btn, "h-9 bg-white/5 px-3 text-sm hover:bg-white/10")}
                  >
                    {busyId === it.questionId ? <Spinner /> : "⇄"} swap
                  </button>
                  <button type="button" disabled={pending || view.items.length <= 1} onClick={() => save(view.items.filter((x) => x.questionId !== it.questionId))} className={cn(btn, "h-9 px-3 text-sm text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]")} aria-label={`remove question ${it.number}`}>
                    ✕ remove
                  </button>
                  {it.cropUrl ? (
                    <a href={it.cropUrl} target="_blank" rel="noreferrer" className={cn(btn, "h-9 px-3 text-sm text-white/60 hover:bg-white/5 hover:text-white")}>
                      view ↗
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-6">
          <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">details</h2>
          <p className="mt-1 text-sm text-white/50">saves when you leave a field.</p>
          <div className="mt-5 grid gap-5 sm:grid-cols-[1fr_160px]">
            <div>
              <label htmlFor="p-title" className="label mb-2 block text-white/55">paper name</label>
              <input id="p-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() !== view.title && save(view.items)} className={cn(inputCls, "h-12")} />
            </div>
            <div>
              <label htmlFor="p-duration" className="label mb-2 block text-white/55">time (minutes)</label>
              <input id="p-duration" type="number" inputMode="numeric" min={5} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} onBlur={() => Number(duration) !== view.durationMinutes && save(view.items)} className={cn(inputCls, "h-12")} />
            </div>
          </div>
          <div className="mt-5">
            <label htmlFor="p-instructions" className="label mb-2 block text-white/55">instructions on the cover (one per line)</label>
            <textarea
              id="p-instructions"
              rows={4}
              value={instructions}
              placeholder={DEFAULT_INSTRUCTIONS.join("\n")}
              onChange={(e) => setInstructions(e.target.value)}
              onBlur={() => instructions.trim() !== (view.customInstructions ? view.instructions.join("\n") : "") && save(view.items)}
              className={cn(inputCls, "py-2.5 leading-relaxed")}
            />
            <p className="mt-1.5 text-[13px] text-white/45">leave empty for the standard ones shown in grey.</p>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} onClick={() => start(async () => { const r = await duplicatePaper(id); if (r && !r.ok) setError(r.message); })} className={cn(btn, "h-10 border border-white/15 px-4 text-sm hover:border-white/40")}>
            duplicate
          </button>
          {confirmDelete ? (
            <>
              <span className="text-sm text-white/70">delete this paper for good?</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => start(async () => { const r = await deletePaper(id); if (r.ok) window.location.assign("/papers"); else setError(r.message ?? "couldn't delete it."); })}
                className={cn(btn, "h-10 bg-[var(--color-c3)] px-4 text-sm text-black")}
              >
                yes, delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={cn(btn, "h-10 px-4 text-sm text-white/70 hover:bg-white/5")}>keep it</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={cn(btn, "h-10 px-4 text-sm text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]")}>delete</button>
          )}
        </div>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="hidden overflow-hidden rounded-3xl border border-white/10 bg-white lg:block">
          <iframe key={previewKey} title="pdf preview of the student paper" src={pdf("student", false)} className="h-[78vh] w-full" />
        </div>
        <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 lg:hidden">
          <p className="label text-white/45">preview</p>
          <p className="mt-1 text-sm text-white/65">pdfs open best in their own tab on phones.</p>
          <a href={pdf("student", false)} target="_blank" rel="noreferrer" className={cn(btn, "mt-4 h-11 w-full border border-white/20 text-sm hover:bg-white/10")}>
            open the preview ↗
          </a>
        </div>
      </aside>
    </div>
  );
}

function IconBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid size-9 place-items-center rounded-full bg-white/5 text-sm font-bold transition-colors hover:bg-white/10 disabled:opacity-30">
      {children}
    </button>
  );
}
