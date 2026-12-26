import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { PROBLEMS, type Problem } from "@/features/viewer/report";
import { formatDateTime } from "@/lib/format-date";
import { resolvePaperReportsAction } from "./actions";

export type PaperReport = { id: string; file_id: string | null; file_name: string; page: number | null; reason: Problem; note: string | null; created_at: string };

/** What students said about the past paper PDFs, one card for each PDF. */
export function PaperReports({ reports, total, canAct }: { reports: PaperReport[]; total: number; canAct: boolean }) {
  const files = [...Map.groupBy(reports, (r) => r.file_id ?? r.file_name)];
  return (
    <section aria-labelledby="papers-title" className="mt-8">
      <h2 id="papers-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
        past papers <span className="label rounded-full bg-c1 px-2.5 py-1 text-black">{total}</span>
      </h2>
      {files.length === 0 ? (
        <p className="mt-4 text-white/60">no open reports on past papers.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {files.map(([key, list]) => {
            const file = list[0]!;
            const page = list.find((r) => r.page)?.page;
            return (
              <li key={key} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
                <h3 className="break-words text-lg font-semibold">{file.file_name}</h3>
                <ul className="mt-3 space-y-2 text-sm">
                  {list.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Badge tone="warn">{PROBLEMS[r.reason]}</Badge>
                      {r.page ? <span>page {r.page}</span> : null}
                      {r.note ? <span className="min-w-0 break-words text-white/80">&ldquo;{r.note}&rdquo;</span> : null}
                      <span className="font-mono text-[12px] text-white/50">{formatDateTime(r.created_at)}</span>
                    </li>
                  ))}
                </ul>
                <ActionForm action={resolvePaperReportsAction} className="mt-4 flex flex-wrap items-center gap-2">
                  {list.map((r) => <input key={r.id} type="hidden" name="id" value={r.id} />)}
                  {file.file_id ? <ButtonLink href={`/past-papers/file/${file.file_id}${page ? `?page=${page}` : ""}`} prefetch={false} variant="white">open the page</ButtonLink> : <span className="text-sm text-white/60">this PDF is no longer on the site.</span>}
                  {canAct ? (
                    <>
                      <SubmitButton name="action" value="fixed" variant="secondary" pendingLabel="saving…">fixed</SubmitButton>
                      <SubmitButton name="action" value="dismissed" variant="ghost" pendingLabel="saving…">dismiss</SubmitButton>
                    </>
                  ) : null}
                </ActionForm>
              </li>
            );
          })}
        </ul>
      )}
      {total > reports.length ? <p className="mt-3 text-sm text-white/50">showing the newest {reports.length}. clear some to see the rest.</p> : null}
    </section>
  );
}
