import Link from "next/link";
import { Badge, Notice } from "@/components/ui/misc";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { CropPicture } from "@/features/reports/CropPicture";
import { PaperReports, type PaperReport } from "@/features/reports/PaperReports";
import { AiReportActions, QuestionReportActions } from "@/features/reports/ReportActions";
import { assetUrl, splitAssets } from "@/features/reports/assets";
import { parseQueue } from "@/features/reports/queue";
import { reasonLabel } from "@/features/reports/reasons";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Reports" };

const PAGE = 20;

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const account = await requireStaff("/admin/reports");
  const canAct = isStaff(account, ["reviewer", "content_editor", "admin"]);
  const page = Math.max(1, Math.min(500, Number.parseInt((await searchParams).page ?? "1", 10) || 1));
  const supabase = await createClient();
  const [{ data, error }, papers] = await Promise.all([
    supabase.rpc("reports_queue", { p_limit: PAGE, p_offset: (page - 1) * PAGE }),
    supabase.from("paper_reports").select("id, file_id, file_name, page, reason, note, created_at", { count: "exact" }).eq("status", "open").order("created_at", { ascending: false }).limit(100),
  ]);
  const queue = parseQueue(data);
  const pages = Math.max(1, Math.ceil(queue.total_questions / PAGE));

  return (
    <>
      <AdminHeader section="reports" title="reports">
        problems people found in past papers and questions. you see how many people reported, never who. a past-paper question that two different people report goes back to the review queue by itself.
        {!canAct ? " your role can look but not decide." : ""}
      </AdminHeader>

      {error || papers.error ? (
        <Notice tone="danger" role="alert" className="mt-8">
          couldn&apos;t load the reports just now. refresh in a minute.
        </Notice>
      ) : null}

      <PaperReports reports={(papers.data ?? []) as PaperReport[]} total={papers.count ?? 0} canAct={canAct} />

      <section aria-labelledby="rq-title" className="mt-12">
        <h2 id="rq-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          questions <span className="label rounded-full bg-c3 px-2.5 py-1 text-black">{queue.total_questions}</span>
        </h2>
        {queue.questions.length === 0 ? (
          <p className="mt-4 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">no open reports on past-paper questions </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {queue.questions.map((q) => {
              const { pictures, markScheme } = splitAssets(q.assets);
              const crop = pictures.find((a) => a.kind === "page_crop") ?? pictures[0];
              return (
                <li key={q.question_id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="label text-white/45">{[q.board, q.subject].filter(Boolean).join(" · ")}</p>
                      <p className="mt-1 text-lg font-semibold">
                        {q.paper || "no paper"} · Q{q.number}
                      </p>
                      <p className="mt-1 font-mono text-[12px] text-white/35">last report {formatDateTime(q.last_at)}</p>
                    </div>
                    <p className="font-display text-3xl font-extrabold tracking-[-0.04em]">
                      {q.marks} <span className="text-base font-normal text-white/50">marks</span>
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <Badge tone={q.people >= 2 ? "danger" : "warn"}>
                      {q.people} {q.people === 1 ? "person" : "people"} reported
                    </Badge>
                    {Object.entries(q.reasons)
                      .sort((a, b) => b[1] - a[1])
                      .map(([reason, n]) => (
                        <Badge key={reason}>
                          {reasonLabel(reason)} · {n}
                        </Badge>
                      ))}
                    <Badge tone={q.status === "approved" ? "success" : "neutral"}>{q.status.replace(/_/g, " ")}</Badge>
                  </div>

                  {q.notes.length > 0 ? (
                    <ul className="mt-4 space-y-1.5 text-sm text-white/75">
                      {q.notes.map((n, i) => (
                        <li key={i} className="break-words rounded-xl bg-white/[0.04] px-3 py-2">
                          “{n}”
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="mt-4">
                    {crop ? (
                      <CropPicture asset={crop} title={`question ${q.number} as students see it`} />
                    ) : (
                      <p className="text-sm text-warn">⚠️ no picture file for this question.</p>
                    )}
                    {markScheme ? (
                      <a href={assetUrl(markScheme.path)} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/10">
                        mark scheme ↗<span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <p className="mt-3 text-sm text-white/45">no mark scheme picture for this one.</p>
                    )}
                  </div>

                  <QuestionReportActions questionId={q.question_id} parts={q.parts} status={q.status} canAct={canAct} />
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 ? (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm">
            {page > 1 ? <Link href={`/admin/reports?page=${page - 1}`} className="rounded-full border border-white/15 px-4 py-2 hover:bg-white/10">← newer</Link> : <span />}
            <span className="text-white/50">
              page {page} of {pages}
            </span>
            {page < pages ? <Link href={`/admin/reports?page=${page + 1}`} className="rounded-full border border-white/15 px-4 py-2 hover:bg-white/10">more →</Link> : <span />}
          </nav>
        ) : null}
      </section>

      <section aria-labelledby="ai-title" className="mt-12">
        <h2 id="ai-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          ai-made questions <span className="label rounded-full bg-c4 px-2.5 py-1 text-black">{queue.total_ai}</span>
        </h2>
        <p className="mt-1 text-sm text-white/50">
          these belong to the people who made them, so we only see what they chose to share: their note, and the question&apos;s text if they ticked &quot;share this question with the team&quot;. ai can be wrong.
        </p>
        {queue.ai.length === 0 ? (
          <p className="mt-4 text-white/50">none.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {queue.ai.map((r) => (
              <li key={r.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="accent">ai-made</Badge>
                  {r.reasons.map((x) => (
                    <Badge key={x}>{reasonLabel(x)}</Badge>
                  ))}
                  <span className="ml-auto font-mono text-[12px] text-white/35">{formatDateTime(r.at)}</span>
                </div>
                {r.note ? <p className="mt-3 break-words text-sm text-white/80">“{r.note}”</p> : <p className="mt-3 text-sm text-white/45">no note.</p>}
                {r.shared_text ? (
                  <div className="mt-3">
                    <p className="label text-white/45">shared by the person who made it</p>
                    <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white/[0.04] p-3 font-sans text-sm text-white/80">{r.shared_text}</pre>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-white/45">they didn&apos;t share the question&apos;s text, so there&apos;s nothing more to open.</p>
                )}
                <AiReportActions reportId={r.id} canAct={canAct} />
              </li>
            ))}
          </ul>
        )}
        {queue.total_ai > queue.ai.length ? <p className="mt-3 text-sm text-white/50">showing the newest {queue.ai.length}. clear some to see the rest.</p> : null}
      </section>
    </>
  );
}
