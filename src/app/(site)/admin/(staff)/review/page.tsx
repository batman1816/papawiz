import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { resolveReviewItemAction, restoreQuestionAction } from "@/features/admin/actions";
import { ApproveAll } from "@/features/admin/ApproveAll";
import { RestorePoints, type BatchRow } from "@/features/reports/RestorePoints";
import { ReviewDeck } from "@/features/reports/ReviewDeck";
import { ReviewFilters } from "@/features/reports/ReviewFilters";
import {
  PAGE_SIZE,
  describeFilter,
  parseFacets,
  parseReviewList,
  parseReviewQuery,
  reviewHref,
  type ReviewFilter,
} from "@/features/reports/review";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Review queue" };

type One<T> = T | T[] | null;
type RejectedRow = {
  id: string;
  question_number: string;
  total_marks: number;
  updated_at: string;
  exam_papers: One<{ paper_number: string; variant: string | null; exam_sessions: One<{ year: number; series: string }> }>;
  syllabus_versions: One<{ syllabuses: One<{ code: string; title: string }> }>;
};
type ReviewItemRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  reason: string;
  confidence: number | null;
  details: unknown;
  created_at: string;
};
type BatchDbRow = { id: string; actor_id: string | null; action: string; label: string; question_count: number; created_at: string; undone_at: string | null };

const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const words = (s: string) => s.replace(/_/g, " ");

function detailText(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const text = Object.entries(details as Record<string, unknown>)
    .filter(([, v]) => v !== null && typeof v !== "object")
    .map(([k, v]) => `${words(k)}: ${String(v)}`)
    .join(" · ");
  return text ? text.slice(0, 300) : null;
}

export default async function AdminReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await requireStaff("/admin/review");
  const canReview = isStaff(account, ["reviewer", "content_editor", "admin"]);
  const query = parseReviewQuery(await searchParams);
  const filter: ReviewFilter = { board: query.board, subject: query.subject, paper: query.paper, reason: query.reason };
  const supabase = await createClient();

  const args = { p_board: filter.board ?? null, p_subject: filter.subject ?? null, p_paper: filter.paper ?? null, p_reason: filter.reason ?? null };
  const [facetTry, listTry, rejRes, itemRes, batchRes] = await Promise.all([
    supabase.rpc("review_facets", args),
    supabase.rpc("review_list", { ...args, p_limit: PAGE_SIZE, p_offset: (query.page - 1) * PAGE_SIZE }),
    supabase
      .from("questions")
      .select("id,question_number,total_marks,updated_at,exam_papers(paper_number,variant,exam_sessions(year,series)),syllabus_versions!questions_syllabus_version_id_fkey(syllabuses(code,title))")
      .eq("status", "rejected")
      .order("updated_at", { ascending: false })
      .limit(20),
    supabase
      .from("review_items")
      .select("id,entity_type,entity_id,reason,confidence,details,created_at")
      .eq("status", "open")
      .neq("entity_type", "question")
      .order("created_at", { ascending: true })
      .limit(100),
    supabase.from("review_batches").select("id,actor_id,action,label,question_count,created_at,undone_at").order("created_at", { ascending: false }).limit(10),
  ]);

  // the first load after a quiet spell reads from disk and can hit the time limit; the second is quick
  const [facetRes, listRes] = await Promise.all([
    facetTry.error ? supabase.rpc("review_facets", args) : facetTry,
    listTry.error ? supabase.rpc("review_list", { ...args, p_limit: PAGE_SIZE, p_offset: (query.page - 1) * PAGE_SIZE }) : listTry,
  ]);

  const facets = parseFacets(facetRes.data);
  const list = parseReviewList(listRes.data);
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  // a stale address (the list got shorter): go to the last page instead of showing nothing
  if (!listRes.error && list.items.length === 0 && list.total > 0 && query.page > 1) redirect(reviewHref({ ...filter, page: pages }));

  const rejected = (rejRes.data ?? []) as unknown as RejectedRow[];
  const otherItems = (itemRes.data ?? []) as ReviewItemRow[];
  const batchRows = (batchRes.data ?? []) as BatchDbRow[];

  // who did each bulk action: first names only (staff can read profiles)
  const actorIds = [...new Set(batchRows.map((b) => b.actor_id).filter((x): x is string => Boolean(x)))];
  const { data: profiles } = actorIds.length ? await supabase.from("profiles").select("id,display_name").in("id", actorIds) : { data: [] };
  const nameOf = new Map((profiles ?? []).map((p) => [p.id as string, (p.display_name as string | null) ?? null]));
  const batches: BatchRow[] = batchRows.map((b) => ({
    id: b.id,
    action: b.action,
    label: b.label,
    count: b.question_count,
    created_at: b.created_at,
    undone_at: b.undone_at,
    by: (b.actor_id && nameOf.get(b.actor_id)) || "a teammate",
  }));

  const description = describeFilter(filter, {
    board: facets.boards.find((b) => b.id === filter.board)?.name,
    subject: facets.subjects.find((s) => s.id === filter.subject)?.name,
    paper: facets.papers.find((p) => p.id === filter.paper)?.label,
  });
  const reasonsForPanel = filter.reason ? [{ reason: filter.reason, n: facets.total }] : facets.reasons;
  const loadError = facetRes.error || listRes.error;

  return (
    <>
      <AdminHeader section="review" title="review queue">
        look at each picture, then approve or reject. pick one paper below to approve it whole.
        {!canReview ? " your role can look but not decide." : ""}
      </AdminHeader>

      {loadError ? (
        <div className="mt-8 space-y-4">
          <Notice tone="danger" role="alert">
            {listRes.error ? "the questions didn't load." : "the counts and filters didn't load, but you can still review the questions below."} the database was slow to answer.
          </Notice>
          <a href={reviewHref({ ...filter, page: query.page })} className={buttonClass("white")}>
            try again
          </a>
        </div>
      ) : null}

      <section aria-labelledby="q-title" className="mt-8">
        <h2 id="q-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          questions{facetRes.error ? null : <span className="label rounded-full bg-c3 px-2.5 py-1 text-black">{facets.total.toLocaleString("en-GB")}</span>}
        </h2>
        {facetRes.error ? null : (
          <>
        <p className="mt-1 text-sm text-white/50">
          {Object.values(filter).some(Boolean) ? `${description}.` : "everything waiting."} {facets.approvable.toLocaleString("en-GB")} of {facets.total.toLocaleString("en-GB")} can be approved (licence cleared and a picture).
        </p>

        <div className="mt-4">
          <ReviewFilters facets={facets} filter={filter} />
        </div>
          </>
        )}

        {canReview && !facetRes.error ? (
          <div className="mt-4">
            <ApproveAll
              key={`${facets.total}-${facets.approvable}-${filter.board}-${filter.subject}-${filter.paper}-${filter.reason}`}
              filter={filter}
              total={facets.total}
              approvable={facets.approvable}
              reasons={reasonsForPanel}
              description={description}
              wholePaper={Boolean(filter.paper)}
            />
          </div>
        ) : null}

        {listRes.error ? null : <ReviewDeck key={list.items.map((i) => i.id).join(",")} initial={list.items} canReview={canReview} total={list.total} />}

        {pages > 1 ? (
          <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm">
            {query.page > 1 ? (
              <Link href={reviewHref({ ...filter, page: query.page - 1 })} className="rounded-full border border-white/15 px-4 py-2.5 hover:bg-white/10">
                ← back
              </Link>
            ) : (
              <span />
            )}
            <span className="text-white/50">
              page {query.page} of {pages.toLocaleString("en-GB")} · {PAGE_SIZE} at a time
            </span>
            {query.page < pages ? (
              <Link href={reviewHref({ ...filter, page: query.page + 1 })} className="rounded-full border border-white/15 px-4 py-2.5 hover:bg-white/10">
                next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>

      <section aria-labelledby="batch-title" className="mt-12">
        <h2 id="batch-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          restore points <span className="label rounded-full bg-white/10 px-2.5 py-1">{batches.length}</span>
        </h2>
        <p className="mt-1 text-sm text-white/50">every bulk approve or reject is saved here. undo puts its questions back in the queue (the last 10 batches).</p>
        <RestorePoints batches={batches} canReview={canReview} />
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
        <p className="mt-1 text-sm text-white/50">flags about files or papers (not questions).</p>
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
