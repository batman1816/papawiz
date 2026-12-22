"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";
import { AssetPicker } from "./AssetPicker";
import { PagePreview } from "./PagePreview";
import { printableText } from "./placeholders";
import { LIMITS, PLACEHOLDERS, defaultSettings, type BrandingSettings } from "./types";

type Patch = (fn: (s: BrandingSettings) => BrandingSettings) => void;

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-3xl border border-line bg-surface p-5">
      <legend className="float-left mb-4 w-full p-0 font-display text-lg font-extrabold lowercase tracking-[-0.03em]">{title}</legend>
      <div className="clear-both space-y-4">
        {hint ? <p className="-mt-2 text-[13px] text-muted">{hint}</p> : null}
        {children}
      </div>
    </fieldset>
  );
}

function Check({ id, label, checked, onChange, disabled }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px] text-ink">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--color-accent,#ff4fa3)]" />
      {label}
    </label>
  );
}

function Range({ id, label, value, min, max, step, shown, onChange }: { id: string; label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void }) {
  return (
    <Field label={label} htmlFor={id} aside={<span className="font-mono text-[12px] text-muted">{shown}</span>}>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-6 w-full accent-[var(--color-accent,#ff4fa3)]" />
    </Field>
  );
}

const slotHint = (
  <>
    you can use{" "}
    {PLACEHOLDERS.map((p, i) => (
      <span key={p}>
        <code className="rounded bg-white/10 px-1 text-[12px]">{`{${p}}`}</code>
        {i < PLACEHOLDERS.length - 1 ? " " : ""}
      </span>
    ))}
    .
  </>
);

export function TemplateEditor({
  userId,
  name,
  initial,
  urls,
  locked,
  institutionFallback,
  onSave,
  onUrl,
  onDirty,
}: {
  userId: string;
  /** Shown above the form; null for the free example. */
  name: string | null;
  initial: BrandingSettings;
  /** Picture links by storage path (signed links, or local ones for fresh uploads). */
  urls: Record<string, string>;
  locked: boolean;
  institutionFallback: string;
  onSave?: (settings: BrandingSettings) => Promise<{ ok: true } | { ok: false; message: string }>;
  onUrl: (path: string, url: string) => void;
  onDirty?: (dirty: boolean) => void;
}) {
  const [s, setS] = useState<BrandingSettings>(initial);
  const [saved, setSaved] = useState<BrandingSettings>(initial);
  const [view, setView] = useState<"cover" | "page">("cover");
  const [kind, setKind] = useState<"exam" | "worksheet">("exam");
  const [copy, setCopy] = useState<"student" | "teacher" | "markscheme">("student");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify(saved), [s, saved]);
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  const patch: Patch = (fn) => {
    setS(fn);
    setNote(null);
  };

  const logoUrl = s.logo.path ? (urls[s.logo.path] ?? null) : null;
  const wmUrl = s.watermark.path ? (urls[s.watermark.path] ?? null) : null;
  const wmText = s.watermark.text;
  const wmPrintable = printableText(wmText);

  async function save() {
    if (!onSave) return;
    setSaving(true);
    setNote(null);
    const r = await onSave(s).catch(() => ({ ok: false as const, message: "couldn't save just now. try again in a minute." }));
    setSaving(false);
    if (r.ok) {
      setSaved(s);
      setNote({ tone: "success", text: "saved. your papers use this next time you download them." });
    } else setNote({ tone: "danger", text: r.message });
  }

  async function previewPdf() {
    setPdfBusy(true);
    setPdfError(null);
    setPdfUrl(null);
    try {
      const res = await fetch("/account/branding/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: s, kind, copy }) });
      if (!res.ok) {
        const msg = await res.text().catch(() => "");
        throw new Error(res.status === 403 || res.status === 401 ? msg || "that's a premium thing." : "couldn't build the preview. try again in a minute.");
      }
      const url = URL.createObjectURL(await res.blob());
      setPdfUrl(url);
      window.open(url, "_blank", "noopener");
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "couldn't build the preview.");
    } finally {
      setPdfBusy(false);
    }
  }

  const fieldsOn = s.cover.fields;
  const setField = (k: keyof typeof fieldsOn, v: boolean) => patch((p) => ({ ...p, cover: { ...p.cover, fields: { ...p.cover.fields, [k]: v } } }));

  const form = (
    <div className="min-w-0 space-y-4">
      <Section title="you" hint="printed on the cover and in your header and footer.">
        <Field label="school or coaching centre" htmlFor="b-inst" hint={institutionFallback && !s.institution ? `empty = we use "${institutionFallback}" from your profile.` : undefined}>
          <Input id="b-inst" value={s.institution} maxLength={LIMITS.institution} placeholder="e.g. Dhaka Grammar School" onChange={(e) => patch((p) => ({ ...p, institution: e.target.value }))} />
        </Field>
      </Section>

      <Section title="logo" hint="shows on the cover, or at the top of the first page when there's no cover.">
        <AssetPicker
          kind="logo"
          userId={userId}
          locked={locked}
          previewUrl={logoUrl}
          hasValue={Boolean(s.logo.path)}
          onUploaded={(path, url) => {
            onUrl(path, url);
            patch((p) => ({ ...p, logo: { ...p.logo, path } }));
          }}
          onRemove={() => patch((p) => ({ ...p, logo: { ...p.logo, path: null } }))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="logo position" htmlFor="b-logo-pos">
            <Select id="b-logo-pos" value={s.logo.position} onChange={(e) => patch((p) => ({ ...p, logo: { ...p.logo, position: e.target.value as BrandingSettings["logo"]["position"] } }))}>
              <option value="left">left</option>
              <option value="centre">centre</option>
              <option value="right">right</option>
            </Select>
          </Field>
          <Field label="logo size" htmlFor="b-logo-size">
            <Select id="b-logo-size" value={s.logo.size} onChange={(e) => patch((p) => ({ ...p, logo: { ...p.logo, size: e.target.value as BrandingSettings["logo"]["size"] } }))}>
              <option value="small">small</option>
              <option value="medium">medium</option>
              <option value="large">large</option>
            </Select>
          </Field>
        </div>
      </Section>

      <Section title="watermark" hint="sits faintly behind the questions on every page. free accounts also keep the papawiz mark.">
        <Field label="watermark type" htmlFor="b-wm-kind">
          <Select id="b-wm-kind" value={s.watermark.kind} onChange={(e) => patch((p) => ({ ...p, watermark: { ...p.watermark, kind: e.target.value as BrandingSettings["watermark"]["kind"] } }))}>
            <option value="none">none</option>
            <option value="text">text</option>
            <option value="image">picture</option>
          </Select>
        </Field>
        {s.watermark.kind === "text" ? (
          <>
            <Field
              label="watermark text"
              htmlFor="b-wm-text"
              aside={<span className="font-mono text-[12px] text-muted">{wmText.length}/{LIMITS.watermarkText}</span>}
              error={wmText.trim() && !wmPrintable ? "that text can't be printed (bangla and emoji aren't supported yet). use english letters and numbers." : null}
              hint={wmText.trim() && wmPrintable && wmPrintable !== wmText.trim() ? `will print as: ${wmPrintable}` : "letters, numbers and common punctuation."}
            >
              <Input id="b-wm-text" value={wmText} maxLength={LIMITS.watermarkText} placeholder="e.g. DHAKA GRAMMAR" onChange={(e) => patch((p) => ({ ...p, watermark: { ...p.watermark, text: e.target.value } }))} />
            </Field>
            <Field label="watermark colour" htmlFor="b-wm-colour" aside={<span className="font-mono text-[12px] text-muted">{s.watermark.colour}</span>}>
              <input id="b-wm-colour" type="color" value={s.watermark.colour} onChange={(e) => patch((p) => ({ ...p, watermark: { ...p.watermark, colour: e.target.value } }))} className="h-11 w-full cursor-pointer rounded-xl border border-line-strong bg-transparent p-1" />
            </Field>
          </>
        ) : null}
        {s.watermark.kind === "image" ? (
          <AssetPicker
            kind="watermark"
            userId={userId}
            locked={locked}
            previewUrl={wmUrl}
            hasValue={Boolean(s.watermark.path)}
            onUploaded={(path, url) => {
              onUrl(path, url);
              patch((p) => ({ ...p, watermark: { ...p.watermark, path } }));
            }}
            onRemove={() => patch((p) => ({ ...p, watermark: { ...p.watermark, path: null } }))}
          />
        ) : null}
        {s.watermark.kind !== "none" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Range id="b-wm-opacity" label="strength" value={Math.round(s.watermark.opacity * 100)} min={Math.round(LIMITS.opacity.min * 100)} max={Math.round(LIMITS.opacity.max * 100)} step={1} shown={`${Math.round(s.watermark.opacity * 100)}%`} onChange={(v) => patch((p) => ({ ...p, watermark: { ...p.watermark, opacity: v / 100 } }))} />
              <Range id="b-wm-rot" label="angle" value={s.watermark.rotation} min={LIMITS.rotation.min} max={LIMITS.rotation.max} step={5} shown={`${s.watermark.rotation}\u00b0`} onChange={(v) => patch((p) => ({ ...p, watermark: { ...p.watermark, rotation: v } }))} />
              <Range id="b-wm-size" label="size" value={s.watermark.size} min={LIMITS.size.min} max={LIMITS.size.max} step={1} shown={`${s.watermark.size}%`} onChange={(v) => patch((p) => ({ ...p, watermark: { ...p.watermark, size: v } }))} />
              <Field label="where" htmlFor="b-wm-pos" hint={s.watermark.repeat ? "tiled watermarks cover the whole page." : undefined}>
                <Select id="b-wm-pos" value={s.watermark.position} disabled={s.watermark.repeat} onChange={(e) => patch((p) => ({ ...p, watermark: { ...p.watermark, position: e.target.value as BrandingSettings["watermark"]["position"] } }))}>
                  <option value="centre">centre</option>
                  <option value="top">top</option>
                  <option value="bottom">bottom</option>
                  <option value="corners">corners</option>
                </Select>
              </Field>
            </div>
            <Check id="b-wm-repeat" label="repeat it across the page (tile)" checked={s.watermark.repeat} onChange={(v) => patch((p) => ({ ...p, watermark: { ...p.watermark, repeat: v } }))} />
            <p className="text-[12.5px] text-muted">we keep it light enough that printed questions stay easy to read.</p>
          </>
        ) : null}
      </Section>

      <Section title="header and footer" hint={slotHint}>
        <div className="grid gap-3 sm:grid-cols-3">
          {(["left", "centre", "right"] as const).map((k) => (
            <Field key={`h${k}`} label={`header ${k}`} htmlFor={`b-h-${k}`}>
              <Input id={`b-h-${k}`} value={s.header[k]} maxLength={LIMITS.slot} onChange={(e) => patch((p) => ({ ...p, header: { ...p.header, [k]: e.target.value } }))} />
            </Field>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {(["left", "centre", "right"] as const).map((k) => (
            <Field key={`f${k}`} label={`footer ${k}`} htmlFor={`b-f-${k}`}>
              <Input id={`b-f-${k}`} value={s.footer[k]} maxLength={LIMITS.slot} onChange={(e) => patch((p) => ({ ...p, footer: { ...p.footer, [k]: e.target.value } }))} />
            </Field>
          ))}
        </div>
        <p className="text-[12.5px] text-muted">free accounts keep a small &quot;made free with papawiz&quot; line in the footer.</p>
      </Section>

      <Section title="cover page" hint="exams open with a cover. worksheets and cover-less papers get a compact name / date / score header.">
        <Check id="b-cover-show" label="show a cover page" checked={s.cover.show} onChange={(v) => patch((p) => ({ ...p, cover: { ...p.cover, show: v } }))} />
        <div className={cn("grid gap-x-4 sm:grid-cols-2", !s.cover.show && "opacity-50")}>
          <Check id="b-cf-name" label="candidate name box" checked={fieldsOn.candidateName} disabled={!s.cover.show} onChange={(v) => setField("candidateName", v)} />
          <Check id="b-cf-number" label="candidate number box" checked={fieldsOn.candidateNumber} disabled={!s.cover.show} onChange={(v) => setField("candidateNumber", v)} />
          <Check id="b-cf-date" label="class / date box" checked={fieldsOn.date} disabled={!s.cover.show} onChange={(v) => setField("date", v)} />
          <Check id="b-cf-dur" label="time allowed" checked={fieldsOn.duration} disabled={!s.cover.show} onChange={(v) => setField("duration", v)} />
          <Check id="b-cf-marks" label="total marks" checked={fieldsOn.totalMarks} disabled={!s.cover.show} onChange={(v) => setField("totalMarks", v)} />
        </div>
        <Field label="extra instructions" htmlFor="b-extra" aside={<span className="font-mono text-[12px] text-muted">{s.cover.extraInstructions.length}/{LIMITS.extraInstructions}</span>} hint="one more line under the usual instructions.">
          <Textarea id="b-extra" rows={3} maxLength={LIMITS.extraInstructions} value={s.cover.extraInstructions} onChange={(e) => patch((p) => ({ ...p, cover: { ...p.cover, extraInstructions: e.target.value } }))} />
        </Field>
      </Section>

      <Section title="look">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="accent colour" htmlFor="b-accent" aside={<span className="font-mono text-[12px] text-muted">{s.accent}</span>} hint="lines and headings.">
            <input id="b-accent" type="color" value={s.accent} onChange={(e) => patch((p) => ({ ...p, accent: e.target.value }))} className="h-11 w-full cursor-pointer rounded-xl border border-line-strong bg-transparent p-1" />
          </Field>
          <Field label="title font" htmlFor="b-font">
            <Select id="b-font" value={s.font} onChange={(e) => patch((p) => ({ ...p, font: e.target.value as BrandingSettings["font"] }))}>
              <option value="sans">clean (sans)</option>
              <option value="serif">classic (serif)</option>
            </Select>
          </Field>
        </div>
      </Section>
    </div>
  );

  const preview = (
    <div className="min-w-0 space-y-3 lg:sticky lg:top-24 lg:self-start">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="preview page" className="inline-flex rounded-full border border-line-strong p-0.5">
          {(["cover", "page"] as const).map((v) => (
            <button key={v} role="tab" type="button" aria-selected={view === v} onClick={() => setView(v)} className={cn("h-8 rounded-full px-4 text-[13px] font-semibold transition-colors", view === v ? "bg-white text-black" : "text-ink-2 hover:text-ink")}>
              {v === "cover" ? "first page" : "inside page"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted">
          <span>paper type</span>
          <select aria-label="paper type for the preview" value={kind} onChange={(e) => setKind(e.target.value as "exam" | "worksheet")} className="h-8 rounded-lg border border-line-strong bg-surface-2 px-2 text-[13px] text-ink">
            <option value="exam">exam</option>
            <option value="worksheet">worksheet</option>
          </select>
        </label>
      </div>
      <div className="mx-auto w-full max-w-[420px]">
        <PagePreview settings={s} view={view} urls={{ logo: logoUrl, watermark: wmUrl }} institutionFallback={institutionFallback} demo={locked} kind={kind} />
      </div>
      <p className="text-center text-[12px] text-faint">a quick mock-up. the pdf button shows the real thing.</p>
      {locked ? null : (
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted">
              copy
              <select value={copy} onChange={(e) => setCopy(e.target.value as typeof copy)} className="h-9 rounded-lg border border-line-strong bg-surface-2 px-2 text-[13px] text-ink">
                <option value="student">student</option>
                <option value="teacher">teacher</option>
                <option value="markscheme">mark scheme</option>
              </select>
            </label>
            <Button onClick={() => void previewPdf()} disabled={pdfBusy} variant="secondary" size="sm" aria-busy={pdfBusy || undefined}>
              {pdfBusy ? <Spinner /> : null}
              {pdfBusy ? "building" : "preview pdf"}
            </Button>
            {pdfUrl ? (
              <a href={pdfUrl} target="_blank" rel="noopener" className="text-[13px] text-accent underline underline-offset-4">
                open it again
              </a>
            ) : null}
          </div>
          {pdfError ? (
            <p role="alert" className="text-[13px] text-danger">
              {pdfError}
            </p>
          ) : (
            <p className="text-[12px] text-muted">builds a sample paper with what you see here (even if it isn&apos;t saved yet).</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {locked ? (
        <Notice tone="accent" title="this is an example">
          play with the settings and watch the page change. saving, uploads and the real pdf preview are for premium accounts.
          <div className="mt-3">
            <ButtonLink href="/upgrade" size="sm">
              go premium
            </ButtonLink>
          </div>
        </Notice>
      ) : null}
      {note ? (
        <Notice tone={note.tone} role={note.tone === "danger" ? "alert" : "status"}>
          {note.text}
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">{name ?? "example template"}</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setS(locked ? initial : defaultSettings());
              setNote(null);
            }}
          >
            reset
          </Button>
          {dirty ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setS(saved);
                setNote(null);
              }}
            >
              undo changes
            </Button>
          ) : null}
          {locked ? (
            <ButtonLink href="/upgrade" size="sm">
              go premium to save
            </ButtonLink>
          ) : (
            <Button size="sm" onClick={() => void save()} disabled={saving || !dirty} aria-busy={saving || undefined}>
              {saving ? <Spinner /> : null}
              {saving ? "saving" : dirty ? "save template" : "saved"}
            </Button>
          )}
        </div>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div className="order-2 min-w-0 lg:order-1">{form}</div>
        <div className="order-1 min-w-0 lg:order-2">{preview}</div>
      </div>
    </div>
  );
}
