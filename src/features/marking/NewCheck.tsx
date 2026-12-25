"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { createClient } from "@/lib/supabase/client";
import { createSubmissionAction, deleteSubmissionAction } from "./actions";
import { PagePicker, type PageItem } from "./PagePicker";
import { PaperPicker, type MyPaper, type PickBoard, type PickedPaper } from "./PaperPicker";
import { uploadPages, type UploadStorage } from "./upload";
import { CONSENT_LABELS, type ConsentBy } from "./types";
import { BUCKET } from "./bucket";

const field = "h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-4 text-[15px] text-white placeholder:text-white/35 focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15 aria-invalid:border-[var(--color-c3)]";
const primary = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--color-c6)] px-7 text-[15px] font-semibold text-black transition-colors hover:bg-[var(--color-accent-ink)] disabled:pointer-events-none disabled:opacity-40";
const ghost = "inline-flex h-12 items-center justify-center rounded-full border border-white/20 px-6 text-[15px] font-semibold text-white transition-colors hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40";

type Step = "paper" | "consent" | "photos";

/** The three steps of a new check: which paper, the consent and a label, then the photos. Ends on /check/<id> with marking started. */
export function NewCheck({ boards, mine }: { boards: PickBoard[]; mine: MyPaper[] }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("paper");
  const [paper, setPaper] = useState<PickedPaper | null>(null);
  const [label, setLabel] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [by, setBy] = useState<ConsentBy | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const created = useRef<{ id: string; userId: string } | null>(null);
  const [locked, setLocked] = useState(false);

  // a new step starts at its heading: long lists would otherwise leave the person looking at the footer
  const top = useRef<HTMLDivElement>(null);
  const shown = useRef<Step>("paper");
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    top.current?.scrollIntoView({ block: "start" });
    top.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [step]);

  /** Picking the paper is the whole first step, so it goes on by itself. The name can still be changed. */
  function pick(p: PickedPaper) {
    if (!label.trim() || label === paper?.title.slice(0, 120)) setLabel(p.title.slice(0, 120));
    setPaper(p);
    setStep("consent");
  }

  const consentOk = agreed && by !== null;
  const detailsOk = label.trim().length > 0 && label.trim().length <= 120 && consentOk;
  const shrinking = pages.some((p) => !p.blob && !p.problem);
  const hasProblem = pages.some((p) => p.problem);
  const failed = pages.some((p) => p.upload === "error");
  const canSend = pages.length > 0 && !shrinking && !hasProblem && !busy;

  function setUpload(index: number, upload: PageItem["upload"], uploadError: string | null) {
    setPages((prev) => prev.map((p, i) => (i === index ? { ...p, upload, uploadError } : p)));
  }

  async function send() {
    if (!paper || !by || !agreed) return;
    setError(null);
    setBusy(true);
    try {
      if (!created.current) {
        const res = await createSubmissionAction({ paper: { kind: paper.kind, id: paper.id }, label, pageCount: pages.length, consent: agreed, consentBy: by });
        if (!res.ok) {
          setError(res.error);
          if (res.field) setFieldError({ field: res.field, message: res.error });
          setBusy(false);
          return;
        }
        created.current = { id: res.id, userId: res.userId };
        setLocked(true);
      }
      const { id, userId } = created.current;
      const todo = pages.map((p, i) => (p.upload === "done" ? -1 : i)).filter((i) => i >= 0);
      for (const i of todo) setUpload(i, "uploading", null);
      const supabase = createClient();
      const storage = supabase.storage.from(BUCKET) as unknown as UploadStorage;
      const blobs = pages.map((p) => p.blob as Blob);
      const results = await uploadPages(storage, userId, id, blobs, todo, (r) => setUpload(r.index, r.error ? "error" : "done", r.error));
      if (results.some((r) => r.error)) {
        setError("some pages didn't upload. retry them below. the ones that worked are saved.");
        setBusy(false);
        return;
      }
      router.push(`/check/${id}?go=1`);
    } catch {
      setError("something went wrong while uploading. check your connection and try again.");
      setBusy(false);
    }
  }

  async function startOver() {
    const c = created.current;
    setBusy(true);
    if (c) {
      const res = await deleteSubmissionAction(c.id).catch(() => ({ ok: false as const, error: "couldn't clear the upload. try again." }));
      if (!res.ok) {
        setError(res.error);
        setBusy(false);
        return;
      }
    }
    created.current = null;
    setLocked(false);
    setPages((prev) => prev.map((p) => ({ ...p, upload: "waiting", uploadError: null })));
    setError(null);
    setBusy(false);
  }

  const stepper = (
    <ol className="mb-8 flex flex-wrap gap-2 text-sm" aria-label="steps">
      {(
        [
          ["paper", "1 · paper"],
          ["consent", "2 · permission"],
          ["photos", "3 · photos"],
        ] as const
      ).map(([id, text]) => (
        <li key={id} aria-current={step === id ? "step" : undefined} className={cn("rounded-full border px-4 py-1.5 font-medium", step === id ? "border-white bg-white text-black" : "border-white/15 text-white/50")}>
          {text}
        </li>
      ))}
    </ol>
  );

  return (
    <div ref={top} className="scroll-mt-20">
      {stepper}

      {step === "paper" ? (
        <section aria-labelledby="s1" className="grid gap-6">
          <h2 id="s1" tabIndex={-1} className="outline-none font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">which paper did you solve?</h2>
          <PaperPicker boards={boards} mine={mine} picked={paper} onPick={pick} />
          {paper ? (
            <div>
              <button type="button" className={primary} onClick={() => setStep("consent")}>
                next →
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {step === "consent" ? (
        <section aria-labelledby="s2" className="grid max-w-2xl gap-6">
          <h2 id="s2" tabIndex={-1} className="outline-none font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">before you send photos</h2>

          <div className="grid gap-1.5">
            <label htmlFor="check-label" className="text-[13px] font-semibold">
              name this check
            </label>
            <input
              id="check-label"
              value={label}
              maxLength={120}
              onChange={(e) => {
                setLabel(e.target.value);
                setFieldError(null);
              }}
              placeholder="mock 1"
              aria-invalid={fieldError?.field === "label" || undefined}
              aria-describedby="check-label-hint"
              autoComplete="off"
              className={field}
            />
            <p id="check-label-hint" className="text-[13px] text-white/55">
              so you can find it later. please don&apos;t write full names here.
            </p>
            {fieldError?.field === "label" ? <p className="text-[13px] text-[#ffb3b3]">{fieldError.message}</p> : null}
          </div>

          <fieldset className="grid gap-4 rounded-3xl border border-white/15 bg-[#0d0d0d] p-5">
            <legend className="label px-2 text-[var(--color-c1)]">read this, then say yes</legend>
            <ul className="grid list-disc gap-2 pl-5 text-[15px] leading-relaxed text-white/80">
              <li>your photos are sent to our AI provider so it can read and mark them.</li>
              <li>the provider&apos;s free service may use them to improve its AI.</li>
              <li>we delete the photos right after marking, and always within 7 days. the marks and what the AI read stay in your account until you delete them.</li>
              <li>the AI can be wrong. it is an estimate, not an official mark.</li>
            </ul>
            <p className="text-sm text-white/60">
              more in the{" "}
              <Link href="/privacy" target="_blank" className="font-semibold text-[var(--color-c6)] underline underline-offset-4">
                privacy policy
              </Link>
              .
            </p>
            <label className="flex cursor-pointer items-start gap-3 text-[15px]">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--color-c6)]" />
              <span>i&apos;ve read this and i&apos;m ok with the photos being sent</span>
            </label>
            <div role="radiogroup" aria-label="who is saying yes" className="grid gap-2">
              {(Object.keys(CONSENT_LABELS) as ConsentBy[]).map((k) => (
                <label key={k} className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 text-[15px] transition-colors", by === k ? "border-[var(--color-c6)] bg-[var(--color-c6)]/10" : "border-white/10 hover:border-white/30")}>
                  <input type="radio" name="consent_by" value={k} checked={by === k} onChange={() => setBy(k)} className="mt-1 size-5 shrink-0 accent-[var(--color-c6)]" />
                  <span>{CONSENT_LABELS[k]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={ghost} onClick={() => setStep("paper")}>
              ← back
            </button>
            <button type="button" className={primary} disabled={!detailsOk} onClick={() => setStep("photos")}>
              next →
            </button>
            {!detailsOk ? <p className="text-sm text-white/45">{label.trim() ? "tick the box and choose who is saying yes." : "give this check a name."}</p> : null}
          </div>
        </section>
      ) : null}

      {step === "photos" ? (
        <section aria-labelledby="s3" className="grid gap-6">
          <div>
            <h2 id="s3" tabIndex={-1} className="outline-none font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">add the pages</h2>
            <p className="mt-1 text-sm text-white/60">
              {label}. photos shrink on your device first (this also removes location data from them). up to 12 pages.
            </p>
          </div>
          <PagePicker pages={pages} setPages={setPages} locked={locked} />

          {error ? (
            <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
              {error}
            </p>
          ) : null}
          {locked && !busy ? (
            <p className="text-sm text-white/55">
              pages are locked while this upload is open. to change them, <button type="button" onClick={startOver} className="font-semibold text-[var(--color-c6)] underline underline-offset-4">start the upload over</button>.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={ghost} disabled={busy || locked} onClick={() => setStep("consent")}>
              ← back
            </button>
            <button type="button" className={primary} disabled={!canSend} onClick={send} aria-busy={busy || undefined}>
              {busy ? (
                <>
                  <Spinner /> uploading…
                </>
              ) : failed ? (
                "retry the failed pages"
              ) : (
                <>upload and mark it <span aria-hidden="true">✨</span></>
              )}
            </button>
            {shrinking ? <p className="text-sm text-white/55" role="status">shrinking photos…</p> : null}
            {hasProblem ? <p className="text-sm text-[#ffb3b3]">remove the page with a problem to go on.</p> : null}
          </div>
          <p className="text-[13px] text-white/45">marking one paper costs 3 ai credits. if it fails you get them back.</p>
        </section>
      ) : null}
    </div>
  );
}
