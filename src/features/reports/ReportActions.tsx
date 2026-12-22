"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { fixMarksAction, resolveReportsAction } from "./actions";
import type { QueuePart } from "./queue";

const inputCls =
  "h-10 w-20 rounded-xl border border-white/15 bg-white/[0.04] px-3 text-center text-[15px] tabular-nums text-white focus:border-[var(--color-c6)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c6)]/15";

/** The one-click answers for a reported past-paper question. */
export function QuestionReportActions({ questionId, parts, status, canAct }: { questionId: string; parts: QueuePart[]; status: string; canAct: boolean }) {
  if (!canAct) return <p className="mt-4 text-sm text-white/50">your role can look but not decide.</p>;
  return (
    <div className="mt-5 border-t border-white/10 pt-5">
      <ActionForm action={resolveReportsAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="question_id" value={questionId} />
        <SubmitButton name="action" value="send_to_review" pendingLabel="sending…">
          {status === "needs_review" ? "close reports (already in review)" : "send to review 🧐"}
        </SubmitButton>
        <SubmitButton name="action" value="resolved" variant="white" pendingLabel="saving…">
          resolved ✅
        </SubmitButton>
        <SubmitButton name="action" value="dismiss" variant="secondary" pendingLabel="saving…">
          dismiss
        </SubmitButton>
      </ActionForm>
      {parts.length > 0 ? (
        <details className="group mt-4 rounded-2xl border border-white/10 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-white/85 marker:text-white/40">fix the marks ✏️</summary>
          <ActionForm action={fixMarksAction} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="question_id" value={questionId} />
            {parts.map((p) => (
              <label key={p.id} className="text-sm text-white/70">
                <span className="label mb-1 block text-white/50">{p.label}</span>
                <input name={`part:${p.id}`} type="number" inputMode="numeric" min={0} max={100} step={1} defaultValue={p.marks} className={inputCls} />
              </label>
            ))}
            <label className="flex basis-full items-center gap-2 text-sm text-white/70">
              <input type="checkbox" name="resolve" value="yes" defaultChecked className="size-4 accent-[var(--color-c6)]" />
              also close its reports
            </label>
            <SubmitButton variant="white" pendingLabel="saving…">
              save marks
            </SubmitButton>
            <p className="basis-full text-[13px] text-white/45">the audit log keeps who changed what, before and after. the total follows the parts.</p>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}

/** Dismiss or resolve one report about an AI-made question. */
export function AiReportActions({ reportId, canAct }: { reportId: string; canAct: boolean }) {
  if (!canAct) return null;
  return (
    <ActionForm action={resolveReportsAction} className="mt-4 flex flex-wrap items-center gap-2">
      <input type="hidden" name="report_id" value={reportId} />
      <SubmitButton name="action" value="resolved" size="sm" variant="white" pendingLabel="saving…">
        resolved ✅
      </SubmitButton>
      <SubmitButton name="action" value="dismiss" size="sm" variant="secondary" pendingLabel="saving…">
        dismiss
      </SubmitButton>
    </ActionForm>
  );
}
