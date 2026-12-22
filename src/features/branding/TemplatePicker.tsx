"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { setPaperTemplate } from "./actions";

export type PickerTemplate = { id: string; name: string; is_default: boolean };

/**
 * Pick the branding template a paper prints with. "default" follows your default template. Saves as soon as you
 * choose (only the paper's template changes). Wire it into the paper editor with the templates from listMyTemplates().
 */
export function TemplatePicker({
  paperId,
  templateId,
  templates,
  className,
}: {
  paperId: string;
  templateId: string | null;
  templates: PickerTemplate[];
  className?: string;
}) {
  const id = useId();
  const [value, setValue] = useState<string>(templateId && templates.some((t) => t.id === templateId) ? templateId : "");
  const [pending, start] = useTransition();
  const [state, setState] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const def = templates.find((t) => t.is_default);

  function change(next: string) {
    const prev = value;
    setValue(next);
    setState(null);
    start(async () => {
      const r = await setPaperTemplate(paperId, next === "" ? null : next).catch(() => ({ ok: false as const, message: "couldn't save that. try again." }));
      if (r.ok) setState({ tone: "ok", text: "saved. download the pdf again to see it." });
      else {
        setValue(prev);
        setState({ tone: "error", text: r.message });
      }
    });
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-semibold text-ink">
        branding template
      </label>
      <select
        id={id}
        value={value}
        disabled={pending}
        aria-busy={pending || undefined}
        onChange={(e) => change(e.target.value)}
        className="h-11 w-full rounded-xl border border-line-strong bg-surface-2 px-3.5 text-[15px] text-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15 disabled:opacity-60"
      >
        <option value="">{def ? `my default (${def.name})` : "plain (no template)"}</option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
            {t.is_default ? " (default)" : ""}
          </option>
        ))}
      </select>
      <p role={state?.tone === "error" ? "alert" : "status"} className={cn("min-h-4 text-[12.5px]", state?.tone === "error" ? "text-danger" : "text-muted")}>
        {pending ? "saving..." : (state?.text ?? "")}
      </p>
      <Link href="/account/branding" className="w-fit text-[12.5px] text-accent underline-offset-4 hover:underline">
        {templates.length === 0 ? "make your first template" : "edit templates"}
      </Link>
    </div>
  );
}
