"use client";

import { useEffect, useState, useTransition } from "react";
import { DownloadLink } from "@/components/ui/download-link";
import { Spinner } from "@/components/ui/submit-button";
import { TemplatePicker, type PickerTemplate } from "@/features/branding/TemplatePicker";
import { cn } from "@/lib/cn";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { AiQuestionCard } from "@/features/aiq/AiQuestionCard";
import { ReportButton } from "@/features/reports/ReportButton";
import { RemakePanel } from "@/features/aiq/RemakePanel";
import { addAiQuestionToPaper, deletePaper, duplicatePaper, replaceQuestion, rerollUnlocked, savePaperEdits, type EditResponse } from "./actions";
import { DEFAULT_INSTRUCTIONS, difficultyLabel, typeLabel } from "./format";
import { SolutionsPanel } from "./SolutionsPanel";
import type { PaperView, PaperViewItem } from "./view";

const DIFF_COLORS: Record<string, string> = { easy: "var(--color-c2)", medium: "var(--color-c1)", hard: "var(--color-c3)" };
const OFFLINE = "couldn't reach papawiz, so that didn't happen. check your internet and try again.";
const inputCls =
  "w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15";

export function Editor({ initial, isNew, canRemake = false, templates = null }: { /** The user's branding templates; null hides the picker (free accounts). */ templates?: PickerTemplate[] | null; initial: PaperView; isNew: boolean; /** Premium (or staff): may use the AI question maker. */ canRemake?: boolean }) {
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
  const [solutionCount, setSolutionCount] = useState(0);
  /** The past-paper question whose "AI remake" panel is open. */
  const [remakeKey, setRemakeKey] = useState<string | null>(null);

  /** True where the preview sits next to the list. A phone would download the whole PDF for a hidden frame. */
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 64rem)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const id = view.id;
  const total = view.items.reduce((a, i) => a + i.marks, 0);
  const target = view.targetMarks ?? total;
  const diff = total - target;

  /** `before` is the paper as it was, for changes that show on screen before they are saved. */
  function run(op: () => Promise<EditResponse>, busy: string | null = null, before?: PaperView) {
    setBusyId(busy);
    start(async () => {
      const res = await op().catch((e): EditResponse => {
        unstable_rethrow(e);
        return { ok: false, message: OFFLINE };
      });
      if (res.ok) {
        setView(res.view);
        setError(null);
        setMessage(res.message ?? "saved ✓");
        setPreviewKey((k) => k + 1);
      } else {
        setError(res.message);
        if (before) setView(before);
      }
      setBusyId(null);
    });
  }

  function save(items: PaperViewItem[], fields?: { title?: string; duration?: string; instructions?: string; kind?: "exam" | "worksheet" }) {
    const minutes = Math.round(Number(fields?.duration ?? duration));
    const t = (fields?.title ?? title).trim();
    if (!t) return setError("give your paper a name.");
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 480) return setError("time must be between 5 and 480 minutes.");
    setView((v) => ({ ...v, kind: fields?.kind ?? v.kind, items: items.map((it, i) => ({ ...it, number: i + 1, marks: it.marksOverride ?? it.naturalMarks })) }));
    run(() =>
      savePaperEdits(id, {
        title: t,
        durationMinutes: minutes,
        instructions: (fields?.instructions ?? instructions).split("\n"),
        kind: fields?.kind ?? view.kind,
        items: items.map((i) => ({ questionId: i.questionId, aiQuestionId: i.aiQuestionId, locked: i.locked, marksOverride: i.marksOverride })),
      }),
      null,
      view,
    );
  }

  const move = (from: number, to: number) => {
    const items = [...view.items];
    const [it] = items.splice(from, 1);
    items.splice(to, 0, it!);
    save(items);
  };

  const worksheet = view.kind === "worksheet";
  const pdf = (copy: "student" | "teacher" | "markscheme", download: boolean) => `/papers/${id}/pdf?copy=${copy}${download ? "&download=1" : ""}`;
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
            <DownloadLink href={pdf("student", true)} className={cn(btn, "h-11 bg-[var(--color-c6)] px-5 text-sm text-black hover:bg-[var(--color-accent-ink)]")}>
              {worksheet ? "download worksheet" : "download student paper"}
            </DownloadLink>
            <DownloadLink href={pdf("markscheme", true)} className={cn(btn, "h-11 border border-white/20 px-5 text-sm hover:bg-white/10")}>
              {worksheet ? "download answer key" : "download mark scheme"}
            </DownloadLink>
            <div className="flex flex-col items-start gap-1">
              <DownloadLink href={pdf("teacher", true)} className={cn(btn, "h-11 border border-white/20 px-5 text-sm hover:bg-white/10")}>
                teacher copy · solved
              </DownloadLink>
              {solutionCount > 0 ? <span className="px-2 text-[11px] text-[var(--color-c4)]">includes AI worked solutions</span> : null}
            </div>
          </div>
          <SolutionsPanel
            paperId={id}
            questionKey={view.items.map((i) => i.key).join(",")}
            onChange={(have, generated) => {
              setSolutionCount(have);
              if (generated) setPreviewKey((k) => k + 1);
            }}
          />
        </div>

        <div aria-live="polite" className={cn("min-h-0", error && "sticky top-20 z-20 rounded-2xl bg-black")}>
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
            <button type="button" disabled={pending} onClick={() => run(() => rerollUnlocked(id), "reroll")} className={cn(btn, "h-11 bg-[var(--color-c2)] px-4 text-sm text-black hover:-translate-y-0.5")}>
              {busyId === "reroll" ? <Spinner /> : <span aria-hidden="true">🎲</span>} reroll unlocked
            </button>
          </div>
          <p className="mt-1 text-sm text-white/50">🔒 lock the ones you love, reroll the rest. swap finds a similar question.</p>
          <p className="mt-1 text-sm text-white/50">
            ✏️ re-marking changes the mark we count and print next to the question, and the totals follow. the original picture still shows the board&apos;s mark, and the mark scheme stays the board&apos;s. need a question with different marks? ✨ ai remake (premium) writes a fresh one for the marks you pick, with its own mark scheme.
          </p>
          <ol className="mt-5 space-y-3">
            {view.items.map((it, i) => {
              const ai = it.ai;
              const mapItems = (fn: (x: PaperViewItem) => PaperViewItem) => view.items.map((x) => (x.key === it.key ? fn(x) : x));
              return (
                <li key={it.key} className={cn("rounded-2xl border p-4", it.locked ? "border-[var(--color-c4)]/60 bg-[var(--color-c4)]/[0.06]" : "border-white/10")}>
                  {ai ? (
                    <AiQuestionCard
                      q={{ ...ai, totalMarks: it.marks }}
                      number={it.number}
                      header={it.marksOverride !== null ? <span className="text-xs text-[var(--color-c1)]">re-marked from {it.naturalMarks}</span> : null}
                    />
                  ) : (
                    <div className="flex items-start gap-3">
                      <span className="font-display text-3xl font-extrabold leading-none tracking-[-0.04em] text-white/90">{it.number}</span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <span className="font-semibold">[{it.marks}]{it.marksOverride !== null ? <span className="ml-1 text-xs font-normal text-[var(--color-c1)]">re-marked from {it.naturalMarks}</span> : null}</span>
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
                  )}
                  <MarksControl item={it} disabled={pending} onChange={(m) => save(mapItems((x) => ({ ...x, marksOverride: m === x.naturalMarks ? null : m })))} />
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <IconBtn label={`move question ${it.number} up`} disabled={pending || i === 0} onClick={() => move(i, i - 1)}>↑</IconBtn>
                    <IconBtn label={`move question ${it.number} down`} disabled={pending || i === view.items.length - 1} onClick={() => move(i, i + 1)}>↓</IconBtn>
                    <button type="button" aria-pressed={it.locked} disabled={pending} onClick={() => save(mapItems((x) => ({ ...x, locked: !x.locked })))} className={cn(btn, "h-11 px-3 text-sm", it.locked ? "bg-[var(--color-c4)] text-black" : "bg-white/5 hover:bg-white/10")}>
                      {it.locked ? "🔒 locked" : "🔓 lock"}
                    </button>
                    {ai ? null : (
                      <button
                        type="button"
                        disabled={pending || it.locked}
                        onClick={() => {
                          const qid = it.questionId!;
                          setAvoid((a) => [...a, qid].slice(-150));
                          run(() => replaceQuestion(id, { questionId: qid, avoid: [...avoid, qid].slice(-150) }), it.key);
                        }}
                        className={cn(btn, "h-11 bg-white/5 px-3 text-sm hover:bg-white/10")}
                      >
                        {busyId === it.key ? <Spinner /> : "⇄"} swap
                      </button>
                    )}
                    {ai ? (
                      <Link href={`/ai-questions?edit=${ai.id}`} className={cn(btn, "h-11 bg-white/5 px-3 text-sm hover:bg-white/10")}>
                        ✏️ edit text
                      </Link>
                    ) : canRemake ? (
                      <button
                        type="button"
                        aria-expanded={remakeKey === it.key}
                        aria-controls={`remake-${it.key}`}
                        onClick={() => setRemakeKey((k) => (k === it.key ? null : it.key))}
                        className={cn(btn, "h-11 border border-[var(--color-c4)]/60 px-3 text-sm text-[var(--color-c4)] hover:bg-[var(--color-c4)]/15")}
                      >
                        ✨ ai remake
                      </button>
                    ) : (
                      <Link href="/pricing" className={cn(btn, "h-11 border border-white/15 px-3 text-sm text-white/60 hover:border-white/40 hover:text-white")} title="premium: the ai writes a new version of this question, with any marks you like">
                        💎 ai remake
                      </Link>
                    )}
                    <button type="button" disabled={pending || view.items.length <= 1} onClick={() => save(view.items.filter((x) => x.key !== it.key))} className={cn(btn, "h-11 px-3 text-sm text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]")} aria-label={`remove question ${it.number}`}>
                      ✕ remove
                    </button>
                    {it.cropUrl ? (
                      <a href={it.cropUrl} target="_blank" rel="noreferrer" className={cn(btn, "h-11 px-3 text-sm text-white/60 hover:bg-white/5 hover:text-white")}>
                        view ↗
                      </a>
                    ) : null}
                    <ReportButton questionId={it.questionId} aiQuestionId={it.aiQuestionId} number={it.number} />
                  </div>
                  {!ai && canRemake && remakeKey === it.key && it.questionId ? (
                    <div id={`remake-${it.key}`} className="mt-4">
                      <RemakePanel
                        idPrefix={`rm-${i}`}
                        source={{ id: it.questionId, label: it.source }}
                        defaultMarks={it.marks}
                        onClose={() => setRemakeKey(null)}
                        actions={(q, busy) => (
                          <>
                            <button
                              type="button"
                              disabled={pending || busy || it.locked}
                              title={it.locked ? "unlock the question first" : undefined}
                              onClick={() =>
                                run(async () => {
                                  const r = await addAiQuestionToPaper(id, { aiQuestionId: q.id, replaceQuestionId: it.questionId });
                                  if (r.ok) setRemakeKey(null);
                                  return r;
                                }, `use:${q.id}`)
                              }
                              className={cn(btn, "h-11 bg-[var(--color-c6)] px-4 text-sm text-black hover:bg-[var(--color-accent-ink)]")}
                            >
                              {busyId === `use:${q.id}` ? <Spinner /> : null} replace this question
                            </button>
                            <button
                              type="button"
                              disabled={pending || busy}
                              onClick={() => run(() => addAiQuestionToPaper(id, { aiQuestionId: q.id }), `add:${q.id}`)}
                              className={cn(btn, "h-11 border border-white/20 px-4 text-sm hover:bg-white/10")}
                            >
                              {busyId === `add:${q.id}` ? <Spinner /> : null} add to paper
                            </button>
                          </>
                        )}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:p-6">
          <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">details</h2>
          <p className="mt-1 text-sm text-white/50">saves when you leave a field.</p>
          <div className="mt-5 flex flex-wrap items-start gap-x-8 gap-y-5">
          <fieldset>
            <legend className="label mb-2 text-white/55">paper type</legend>
            <div className="inline-flex rounded-full border border-white/15 p-1">
              {(["exam", "worksheet"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={view.kind === k}
                  disabled={pending}
                  onClick={() => view.kind !== k && save(view.items, { kind: k })}
                  className={cn("h-11 rounded-full px-4 text-sm font-semibold transition-colors", view.kind === k ? "bg-[var(--color-c6)] text-black" : "text-white/70 hover:bg-white/10")}
                >
                  {k === "exam" ? "exam paper" : "worksheet"}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[13px] text-white/45">worksheets skip the exam cover and timer: just a name line, your title and the questions.</p>
          </fieldset>
          {templates ? <TemplatePicker paperId={id} templateId={view.templateId} templates={templates} className="min-w-0" /> : null}
          </div>
          <div className={cn("mt-5 grid gap-5", !worksheet && "sm:grid-cols-[1fr_160px]")}>
            <div>
              <label htmlFor="p-title" className="label mb-2 block text-white/55">paper name</label>
              <input id="p-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() !== view.title && save(view.items)} className={cn(inputCls, "h-12")} />
            </div>
 {worksheet ? null : <div>
              <label htmlFor="p-duration" className="label mb-2 block text-white/55">time (minutes)</label>
              <input id="p-duration" type="number" inputMode="numeric" min={5} max={480} value={duration} onChange={(e) => setDuration(e.target.value)} onBlur={() => Number(duration) !== view.durationMinutes && save(view.items)} className={cn(inputCls, "h-12")} />
            </div>}
          </div>
          <div className="mt-5">
            <label htmlFor="p-instructions" className="label mb-2 block text-white/55">{worksheet ? "notes at the top (one per line)" : "instructions on the cover (one per line)"}</label>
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
          <button type="button" disabled={pending} onClick={() => start(async () => { try { const r = await duplicatePaper(id); if (r && !r.ok) setError(r.message); } catch (e) { unstable_rethrow(e); setError(OFFLINE); } })} className={cn(btn, "h-11 border border-white/15 px-4 text-sm hover:border-white/40")}>
            duplicate
          </button>
          {confirmDelete ? (
            <>
              <span className="text-sm text-white/70">delete this paper for good?</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => start(async () => { try { const r = await deletePaper(id); if (r.ok) window.location.assign("/papers"); else setError(r.message ?? "couldn't delete it."); } catch (e) { unstable_rethrow(e); setError(OFFLINE); } })}
                className={cn(btn, "h-11 bg-[var(--color-c3)] px-4 text-sm text-black")}
              >
                yes, delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={cn(btn, "h-11 px-4 text-sm text-white/70 hover:bg-white/5")}>keep it</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={cn(btn, "h-11 px-4 text-sm text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]")}>delete</button>
          )}
        </div>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="hidden overflow-hidden rounded-3xl border border-white/10 bg-white lg:block">
          {wide ? <iframe key={previewKey} title="pdf preview of the student paper" src={pdf("student", false)} className="h-[78vh] w-full" /> : null}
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
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="grid size-11 place-items-center rounded-full bg-white/5 text-sm font-bold transition-colors hover:bg-white/10 disabled:opacity-30">
      {children}
    </button>
  );
}

/** Re-mark one question: nudge up or down, or reset to the board's mark. */
function MarksControl({ item, disabled, onChange }: { item: PaperViewItem; disabled?: boolean; onChange: (marks: number) => void }) {
  const stepBtn = "grid size-11 place-items-center rounded-full bg-white/5 text-sm font-bold transition-colors hover:bg-white/10 disabled:opacity-30";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="label text-white/45">marks</span>
      <button type="button" aria-label={`one mark less for question ${item.number}`} disabled={disabled || item.marks <= 1} onClick={() => onChange(item.marks - 1)} className={stepBtn}>−</button>
      <span className="min-w-6 text-center font-semibold tabular-nums" aria-live="polite">{item.marks}</span>
      <button type="button" aria-label={`one mark more for question ${item.number}`} disabled={disabled || item.marks >= 100} onClick={() => onChange(item.marks + 1)} className={stepBtn}>+</button>
      {item.marksOverride !== null ? (
        <button type="button" disabled={disabled} onClick={() => onChange(item.naturalMarks)} className="min-h-11 rounded-full px-3 text-xs text-[var(--color-c1)] hover:bg-white/5">
          reset to {item.naturalMarks}
        </button>
      ) : null}
    </div>
  );
}
