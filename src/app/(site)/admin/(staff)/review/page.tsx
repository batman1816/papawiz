import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { resolveReviewItemAction, restoreQuestionAction, reviewQuestionAction } from "@/features/admin/actions";
import { ApproveAll } from "@/features/admin/ApproveAll";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Review queue" };

type One<T> = T | T[] | null;
type QuestionRow = {
  id: string;
  question_number: string;
  total_marks: number;
  licence_status: string;
  extraction_confidence: number | null;
  created_at: string;
  source_documents: One<{ file_name: string; kind: string }>;
  exam_papers: One<{ paper_number: string; variant: string | null; title: string | null; exam_sessions: One<{ year: number; series: string }> }>;
  syllabus_versions: One<{ version_label: string; syllabuses: One<{ code: string; title: string }> }>;
  question_assets: { id: string; kind: string; storage_path: string; page_number: number | null }[];
};
type RejectedRow = {
  id: string;
  question_number: string;
  total_marks: number;
  updated_at: string;
  exam_papers: One<{ paper_number: string; variant: string | null; exam_sessions: One<{ year: number; series: string }> }>;
  syllabus_versions: One<{ syllabuses: One<{ code: string; title: string }> }>;
};
type ReviewItem = {
  id: string;
  entity_type: string;
  entity_id: string;
  reason: string;
  confidence: number | null;
  details: unknown;
  created_at: string;
};

const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const APPROVABLE = new Set(["permitted", "licensed", "owner_authorised"]);

function assetUrl(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/question-assets/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function words(s: string) {
  return s.replace(/_/g, " ");
}

function detailText(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const text = Object.entries(details as Record<string, unknown>)
    .filter(([, v]) => v !== null && typeof v !== "object")
    .map(([k, v]) => `${words(k)}: ${String(v)}`)
    .join(" · ");
  return text ? text.slice(0, 300) : null;
}

export default async function AdminReviewPage() {
  const account = await requireStaff("/admin/review");
  const canReview = isStaff(account, ["reviewer", "content_editor", "admin"]);
  const supabase = await createClient();

  const [qRes, iRes, rejRes, waitRes] = await Promise.all([
    supabase
      .from("questions")
      .select(
        "id,question_number,total_marks,licence_status,extraction_confidence,created_at," +
          "source_documents(file_name,kind)," +
          "exam_papers(paper_number,variant,title,exam_sessions(year,series))," +
          "syllabus_versions!questions_syllabus_version_id_fkey(version_label,syllabuses(code,title))," +
          "question_assets(id,kind,storage_path,page_number)",
      )
      .eq("status", "needs_review")
      .order("created_at", { ascending: true })
      .limit(50),
    supabase
      .from("review_items")
      .select("id,entity_type,entity_id,reason,confidence,details,created_at")
      .eq("status", "open")
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("questions")
      .select("id,question_number,total_marks,updated_at,exam_papers(paper_number,variant,exam_sessions(year,series)),syllabus_versions!questions_syllabus_version_id_fkey(syllabuses(code,title))")
      .eq("status", "rejected")
      .order("updated_at", { ascending: false })
      .limit(20),
    supabase.from("questions").select("id", { count: "exact", head: true }).eq("status", "needs_review"),
  ]);
  const rejected = (rejRes.data ?? []) as unknown as RejectedRow[];
  const waitingTotal = waitRes.count ?? 0;
  // the question's own picture only: the mark scheme cut-out is a separate asset
  const questions = ((qRes.data ?? []) as unknown as QuestionRow[]).map((q) => ({
    ...q,
    question_assets: q.question_assets.filter((x) => x.kind !== "mark_scheme_crop"),
  }));
  const items = (iRes.data ?? []) as ReviewItem[];
  const questionIds = new Set(questions.map((q) => q.id));
  const itemsFor = (id: string) => items.filter((i) => i.entity_type === "question" && i.entity_id === id);
  const otherItems = items.filter((i) => !(i.entity_type === "question" && questionIds.has(i.entity_id)));

  return (
    <>
      <AdminHeader section="review" title="review queue">
        questions the importer wasn&apos;t sure about. open the crop, check it against the source, then approve or reject.
        {!canReview ? " your role can look but not decide." : ""}
      </AdminHeader>

      {qRes.error || iRes.error ? (
        <Notice tone="danger" role="alert" className="mt-8">
          couldn&apos;t load the review queue just now. refresh in a minute.
        </Notice>
      ) : null}

      <section aria-labelledby="q-title" className="mt-8">
        <h2 id="q-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          questions <span className="label rounded-full bg-c3 px-2.5 py-1 text-black">{waitingTotal || questions.length}</span>
        </h2>
        {canReview ? (
          <div className="mt-3">
            <ApproveAll waiting={waitingTotal} />
          </div>
        ) : null}
        {questions.length === 0 ? (
          <p className="mt-4 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">
            nothing needs review right now 🎉
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {questions.map((q) => {
              const paper = one(q.exam_papers);
              const session = paper ? one(paper.exam_sessions) : null;
              const version = one(q.syllabus_versions);
              const syllabus = version ? one(version.syllabuses) : null;
              const doc = one(q.source_documents);
              const reasons = itemsFor(q.id);
              const approvable = APPROVABLE.has(q.licence_status);
              return (
                <li key={q.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="label text-white/45">
                        {[syllabus?.code, syllabus?.title].filter(Boolean).join(" · ") || "unknown syllabus"}
                      </p>
                      <p className="mt-1 text-lg font-semibold">
                        {paper ? `paper ${paper.paper_number}${paper.variant ? `/${paper.variant}` : ""}` : "no paper"}
                        {session ? ` · ${session.series} ${session.year}` : ""} · Q{q.question_number}
                      </p>
                      {doc ? <p className="break-all text-sm text-white/50">from {doc.file_name}</p> : null}
                    </div>
                    <p className="font-display text-3xl font-extrabold tracking-[-0.04em]">
                      {q.total_marks} <span className="text-base font-normal text-white/50">marks</span>
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <Badge tone={approvable ? "success" : "warn"}>licence: {words(q.licence_status)}</Badge>
                    {q.extraction_confidence !== null ? (
                      <Badge>confidence {Math.round(q.extraction_confidence * 100)}%</Badge>
                    ) : null}
                  </div>

                  <div className="mt-4">
                    <p className="label text-white/45">why it&apos;s here</p>
                    {reasons.length === 0 ? (
                      <p className="mt-1 text-sm text-white/60">no reason recorded.</p>
                    ) : (
                      <ul className="mt-1 space-y-1 text-sm text-white/80">
                        {reasons.map((r) => (
                          <li key={r.id}>
                            • {words(r.reason)}
                            {r.confidence !== null ? ` (${Math.round(r.confidence * 100)}%)` : ""}
                            {detailText(r.details) ? <span className="text-white/50"> · {detailText(r.details)}</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {q.question_assets.length === 0 ? (
                      <p className="text-sm text-warn">⚠️ no crop file. it can&apos;t be printed until one is added.</p>
                    ) : (
                      q.question_assets.map((a, i) => (
                        <a
                          key={a.id}
                          href={assetUrl(a.storage_path)}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-white/85 transition-colors hover:bg-white/10"
                        >
                          open crop {q.question_assets.length > 1 ? i + 1 : ""} ↗
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      ))
                    )}
                  </div>

                  {canReview ? (
                    <ActionForm action={reviewQuestionAction} className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-5">
                      <input type="hidden" name="question_id" value={q.id} />
                      <SubmitButton name="decision" value="approve" pendingLabel="saving…" disabled={!approvable}>
                        approve ✅
                      </SubmitButton>
                      <SubmitButton name="decision" value="reject" variant="secondary" pendingLabel="saving…">
                        reject
                      </SubmitButton>
                      {!approvable ? (
                        <p className="basis-full text-[13px] text-warn">
                          approve is off: the licence must be permitted, licensed or owner-authorised first.
                        </p>
                      ) : null}
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="rej-title" className="mt-12">
        <h2 id="rej-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          rejected <span className="label rounded-full bg-white/10 px-2.5 py-1">{rejected.length}</span>
        </h2>
        <p className="mt-1 text-sm text-white/50">the 20 most recent. restore puts one back in the queue, nothing is lost.</p>
        {rejected.length === 0 ? (
          <p className="mt-4 text-white/50">none.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {rejected.map((r) => {
              const paper = one(r.exam_papers);
              const session = paper ? one(paper.exam_sessions) : null;
              const version = one(r.syllabus_versions);
              const syllabus = version ? one(version.syllabuses) : null;
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-white/10 bg-[#0d0d0d] p-4">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {syllabus?.code ?? "?"} {paper ? `· paper ${paper.paper_number}${paper.variant ? `/${paper.variant}` : ""}` : ""}
                      {session ? ` · ${session.series} ${session.year}` : ""} · Q{r.question_number} · {r.total_marks} marks
                    </p>
                    <p className="font-mono text-[12px] text-white/35">rejected {formatDateTime(r.updated_at)}</p>
                  </div>
                  {canReview ? (
                    <ActionForm action={restoreQuestionAction} className="flex items-center gap-2">
                      <input type="hidden" name="question_id" value={r.id} />
                      <SubmitButton size="sm" variant="white" pendingLabel="restoring…">
                        restore ↩
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="items-title" className="mt-12">
        <h2 id="items-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          other open items
        </h2>
        <p className="mt-1 text-sm text-white/50">flags about files, papers or questions that aren&apos;t in the list above.</p>
        {otherItems.length === 0 ? (
          <p className="mt-4 text-white/50">none.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {otherItems.map((i) => (
              <li key={i.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{words(i.entity_type)}</Badge>
                  <p className="font-semibold">{words(i.reason)}</p>
                  {i.confidence !== null ? <span className="text-sm text-white/50">{Math.round(i.confidence * 100)}%</span> : null}
                </div>
                {detailText(i.details) ? <p className="mt-2 break-words text-sm text-white/60">{detailText(i.details)}</p> : null}
                <p className="mt-2 font-mono text-[12px] text-white/35">
                  {i.entity_id} · {formatDateTime(i.created_at)}
                </p>
                {canReview ? (
                  <ActionForm action={resolveReviewItemAction} className="mt-3 flex flex-wrap gap-2">
                    <input type="hidden" name="item_id" value={i.id} />
                    <SubmitButton name="outcome" value="resolved" size="sm" variant="white" pendingLabel="saving…">
                      resolved
                    </SubmitButton>
                    <SubmitButton name="outcome" value="dismissed" size="sm" variant="secondary" pendingLabel="saving…">
                      dismiss
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
