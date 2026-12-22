"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { undoBatchAction } from "@/features/admin/actions";
import { formatDateTime } from "@/lib/format-date";

export type BatchRow = {
  id: string;
  action: string;
  label: string;
  count: number;
  created_at: string;
  undone_at: string | null;
  by: string;
};

/** The last 10 bulk approvals / rejections, each with an "undo this batch" button. */
export function RestorePoints({ batches, canReview }: { batches: BatchRow[]; canReview: boolean }) {
  if (batches.length === 0) return <p className="mt-4 text-white/50">no bulk actions yet.</p>;
  return (
    <ul className="mt-4 space-y-3">
      {batches.map((b) => (
        <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/10 bg-[#0d0d0d] p-4">
          <div className="min-w-0">
            <p className="font-semibold">
              {b.action === "approve" ? "approved" : "rejected"} {b.count.toLocaleString("en-GB")}
              {b.undone_at ? <span className="ml-2 text-sm font-normal text-white/50">· undone {formatDateTime(b.undone_at)}</span> : null}
            </p>
            {b.label ? <p className="break-words text-sm text-white/55">{b.label}</p> : null}
            <p className="font-mono text-[12px] text-white/35">
              {b.by} · {formatDateTime(b.created_at)}
            </p>
          </div>
          {canReview && !b.undone_at ? (
            <ActionForm action={undoBatchAction} className="flex items-center gap-2">
              <input type="hidden" name="batch_id" value={b.id} />
              <SubmitButton size="sm" variant="white" pendingLabel="undoing…">
                undo this batch ↩
              </SubmitButton>
            </ActionForm>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
