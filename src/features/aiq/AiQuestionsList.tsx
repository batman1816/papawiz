"use client";

import Link from "next/link";
import { useId, useMemo, useState, useTransition } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { addAiQuestionToPaper } from "@/features/papers/actions";
import { deleteAiQuestionAction, makeWorksheetAction } from "./actions";
import { AiQuestionCard } from "./AiQuestionCard";
import { EditForm } from "./EditForm";
import type { AiqListItem } from "./types";

const btn = "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-40";
const field =
  "w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c4)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c4)]/15";

export type MyPaper = { id: string; title: string };

/** The user's AI questions: filter by subject, tick some for a worksheet, and edit, delete or add each to a paper. */
export function AiQuestionsList({ items: initial, papers, editId }: { items: AiqListItem[]; papers: MyPaper[]; editId?: string | null }) {
  const uid = useId();
  const [items, setItems] = useState(initial);
  const [subject, setSubject] = useState<string>("all");
  const [ticked, setTicked] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(editId && initial.some((q) => q.id === editId) ? editId : null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [title, setTitle] = useState("my worksheet");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const subjects = useMemo(() => [...new Set(items.map((q) => q.subject ?? "other"))].sort(), [items]);
  const shown = items.filter((q) => subject === "all" || (q.subject ?? "other") === subject);
  const tickedShown = ticked.filter((id) => items.some((q) => q.id === id));

  const toggle = (id: string) => setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const say = (kind: "ok" | "error", text: string) => setMessage({ kind, text });

  function makeWorksheet(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy("worksheet");
    start(async () => {
      // the order on the worksheet is the order they were ticked in
      const res = await makeWorksheetAction({ ids: tickedShown, title: title.trim() });
      // a success redirects; only a failure comes back here
      if (res && !res.ok) say("error", res.message);
      setBusy(null);
    });
  }

  if (items.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-white/20 px-6 py-14 text-center">
        <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">no AI questions yet</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-white/60">pick a past-paper question and the ai writes new ones like it, with answers and a mark scheme. they show up here.</p>
        <Link href="/ai-questions/new" className={cn(btn, "mt-6 h-11 bg-[var(--color-c6)] px-5 text-sm text-black hover:bg-[var(--color-accent-ink)]")}>
          make my first questions
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {subjects.length > 1 ? (
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <label htmlFor={`${uid}-subject`} className="label mb-2 block text-white/55">subject</label>
          <select id={`${uid}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} className={cn(field, "h-11 min-w-[200px]")}>
            <option value="all">all subjects ({items.length})</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s} ({items.filter((q) => (q.subject ?? "other") === s).length})
              </option>
            ))}
          </select>
        </div>
        <p className="pb-3 text-sm text-white/50">{shown.length} question{shown.length === 1 ? "" : "s"}</p>
      </div>
      ) : null}

      {tickedShown.length === 0 ? (
        <p className="text-[15px] text-white/65">want a worksheet? tick the questions you want on it.</p>
      ) : (
        <form onSubmit={makeWorksheet} className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-4">
          <p className="font-semibold">make a worksheet</p>
          <p className="mt-1 text-sm text-white/55">
            {`${tickedShown.length} ticked, ${items.filter((q) => tickedShown.includes(q.id)).reduce((a, q) => a + q.totalMarks, 0)} marks.`}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label htmlFor={`${uid}-ws`} className="label mb-2 block text-white/55">worksheet name</label>
              <input id={`${uid}-ws`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. triangles practice" className={cn(field, "h-11")} />
            </div>
            <button type="submit" disabled={pending || tickedShown.length === 0 || !title.trim()} className={cn(btn, "h-11 bg-[var(--color-c6)] px-5 text-sm text-black hover:bg-[var(--color-accent-ink)]")}>
              {busy === "worksheet" ? <Spinner /> : <span aria-hidden="true">📝</span>} make worksheet
            </button>
          </div>
        </form>
      )}

      <div aria-live="polite">
        {message ? (
          <p role={message.kind === "error" ? "alert" : undefined} className={cn("rounded-2xl border px-4 py-3 text-sm", message.kind === "error" ? "border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 text-[#ffb3b3]" : "border-[var(--color-c2)]/30 bg-[var(--color-c2)]/10 text-[var(--color-c2)]")}>
            {message.text}
          </p>
        ) : null}
      </div>

      <ul className="space-y-4">
        {shown.map((q) => (
          <QuestionRow
            key={q.id}
            q={q}
            papers={papers}
            ticked={tickedShown.indexOf(q.id)}
            onTick={() => toggle(q.id)}
            editing={editing === q.id}
            onEdit={() => setEditing(editing === q.id ? null : q.id)}
            onChange={(next) => setItems((l) => l.map((x) => (x.id === q.id ? next : x)))}
            onGone={() => {
              setItems((l) => l.filter((x) => x.id !== q.id));
              setTicked((t) => t.filter((x) => x !== q.id));
            }}
            say={say}
          />
        ))}
      </ul>
    </div>
  );
}

function QuestionRow({
  q,
  papers,
  ticked,
  onTick,
  editing,
  onEdit,
  onChange,
  onGone,
  say,
}: {
  q: AiqListItem;
  papers: MyPaper[];
  /** Position in the ticked list (0-based), or -1. */
  ticked: number;
  onTick: () => void;
  editing: boolean;
  onEdit: () => void;
  onChange: (q: AiqListItem) => void;
  onGone: () => void;
  say: (kind: "ok" | "error", text: string) => void;
}) {
  const uid = useId();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [paperId, setPaperId] = useState("");
  const [askDelete, setAskDelete] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const free = papers.filter((p) => !q.inPapers.some((u) => u.id === p.id));

  function addToPaper() {
    if (!paperId) return;
    setBusy("add");
    start(async () => {
      const res = await addAiQuestionToPaper(paperId, { aiQuestionId: q.id });
      if (res.ok) {
        const paper = papers.find((p) => p.id === paperId);
        if (paper) onChange({ ...q, inPapers: [...q.inPapers, paper] });
        say("ok", `added to "${paper?.title ?? "your paper"}". open it to see it.`);
        setPaperId("");
      } else say("error", res.message);
      setBusy(null);
    });
  }

  function remove() {
    // the database refuses while a paper uses it: say so before we ask it
    if (q.inPapers.length > 0) {
      setBlocked(true);
      setAskDelete(false);
      return;
    }
    setBusy("delete");
    start(async () => {
      const res = await deleteAiQuestionAction(q.id);
      if (res.ok) {
        say("ok", "deleted.");
        onGone();
      } else {
        say("error", res.message);
        setAskDelete(false);
      }
      setBusy(null);
    });
  }

  return (
    <li id={`aiq-${q.id}`} className={cn("rounded-3xl border bg-[#0d0d0d] p-4 md:p-5", ticked >= 0 ? "border-[var(--color-c6)]/60" : "border-white/10")}>
      <div className="flex items-start gap-3">
        <input
          id={`${uid}-tick`}
          type="checkbox"
          checked={ticked >= 0}
          onChange={onTick}
          aria-label="add this question to a new worksheet"
          className="mt-1.5 size-5 shrink-0 cursor-pointer"
          style={{ accentColor: "var(--color-c6)" }}
        />
        <div className="min-w-0 flex-1">
          {editing ? (
            <EditForm
              q={q}
              onCancel={onEdit}
              onSaved={(next) => {
                onChange({ ...q, ...next });
                say("ok", "saved. it's marked 'not checked' now, because you changed it.");
                onEdit();
              }}
            />
          ) : (
            <AiQuestionCard
              q={q}
              header={
                <>
                  {ticked >= 0 ? <span className="text-xs text-[var(--color-c6)]">worksheet #{ticked + 1}</span> : null}
                  {q.subject ? <span className="text-xs text-white/50">{q.subject.toLowerCase()}</span> : null}
                </>
              }
            >
              <button type="button" disabled={pending} onClick={onEdit} className={cn(btn, "h-10 bg-white/5 px-4 text-sm hover:bg-white/10")}>
                edit
              </button>
              {askDelete ? (
                <>
                  <span className="self-center text-sm text-white/70">delete it for good?</span>
                  <button type="button" disabled={pending} onClick={remove} className={cn(btn, "h-10 bg-[var(--color-c3)] px-4 text-sm text-black")}>
                    {busy === "delete" ? <Spinner /> : null} yes, delete
                  </button>
                  <button type="button" onClick={() => setAskDelete(false)} className={cn(btn, "h-10 px-4 text-sm text-white/70 hover:bg-white/5")}>
                    keep it
                  </button>
                </>
              ) : (
                <button type="button" disabled={pending} onClick={() => (q.inPapers.length > 0 ? setBlocked((b) => !b) : setAskDelete(true))} className={cn(btn, "h-10 px-4 text-sm text-white/60 hover:bg-white/5 hover:text-[var(--color-c3)]")}>
                  delete
                </button>
              )}
            </AiQuestionCard>
          )}

          {!editing && q.basedOn ? <p className="mt-3 font-mono text-xs text-white/45">based on {q.basedOn}</p> : null}

          {!editing && blocked && q.inPapers.length > 0 ? (
            <p role="status" className="mt-3 rounded-2xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/10 px-4 py-3 text-sm text-[var(--color-c1)]">
              you can&apos;t delete this yet: it&apos;s in {q.inPapers.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? ", " : ""}
                  <Link href={`/papers/${p.id}`} className="underline">&quot;{p.title}&quot;</Link>
                </span>
              ))}. open the paper, press ✕ remove on this question, then come back and delete it.
            </p>
          ) : null}

          {!editing ? (
            <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
              <div className="min-w-[200px] flex-1">
                <label htmlFor={`${uid}-paper`} className="mb-1.5 block text-[13px] text-white/50">add to one of my papers</label>
                <select id={`${uid}-paper`} value={paperId} onChange={(e) => setPaperId(e.target.value)} className={cn(field, "h-11")} disabled={free.length === 0}>
                  <option value="">{papers.length === 0 ? "you have no papers yet" : free.length === 0 ? "it's in all of them" : "pick a paper…"}</option>
                  {free.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" disabled={pending || !paperId} onClick={addToPaper} className={cn(btn, "h-11 border border-white/20 px-4 text-sm hover:bg-white/10")}>
                {busy === "add" ? <Spinner /> : null} add
              </button>
              {q.inPapers.length > 0 ? (
                <p className="basis-full text-[13px] text-white/50">
                  in:{" "}
                  {q.inPapers.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 ? ", " : ""}
                      <Link href={`/papers/${p.id}`} className="underline hover:text-white">{p.title}</Link>
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}
