import { AdminHeader } from "@/features/admin/AdminHeader";
import { StatTile, UsageMeter } from "@/features/admin/Meter";
import { buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";
import { isStaff, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Overview" };

type Overview = {
  questions: Record<string, number> | null;
  usable_questions: number;
  subjects: number;
  syllabuses: number;
  exam_papers: number;
  source_documents: number;
  open_reviews: number;
  users: number;
  active_subscriptions: number;
  pending_requests: number;
  new_messages: number;
  generated_papers: number;
  storage_bytes: number;
  database_bytes: number;
};

const STATUSES = [
  { key: "draft", label: "draft", dot: "bg-white/40" },
  { key: "needs_review", label: "needs review", dot: "bg-c1" },
  { key: "approved", label: "approved", dot: "bg-c2" },
  { key: "rejected", label: "rejected", dot: "bg-c3" },
  { key: "retired", label: "retired", dot: "bg-white/20" },
];

// Supabase free plan limits.
const STORAGE_LIMIT = 1024 ** 3; // 1 GB
const DATABASE_LIMIT = 500 * 1024 ** 2; // 500 MB

export default async function AdminOverviewPage() {
  const account = await requireStaff("/admin");
  const isAdmin = isStaff(account, ["admin"]);
  const supabase = await createClient();
  let { data, error } = await supabase.rpc("admin_overview");
  // the first read after a quiet spell can hit the database's time limit; the second is quick
  if (error) ({ data, error } = await supabase.rpc("admin_overview"));
  const o = (data ?? null) as Overview | null;

  return (
    <>
      <AdminHeader section="overview" title="overview" />

      {error || !o ? (
        <div className="mt-8 space-y-4">
          <Notice tone="danger" role="alert">
            the numbers didn&apos;t load. the database was slow to answer.
          </Notice>
          <a href="/admin" className={buttonClass("white")}>
            try again
          </a>
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          <section aria-labelledby="todo-title">
            <h2 id="todo-title" className="label text-white/45">
              needs you
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {isAdmin ? <StatTile label="premium requests waiting" value={o.pending_requests} dot="bg-c6" href="/admin/requests" /> : null}
              <StatTile label="new messages" value={o.new_messages} dot="bg-c2" href="/admin/messages" />
              <StatTile label="questions to review" value={o.open_reviews} dot="bg-c3" href="/admin/review" />
            </div>
          </section>

          <section aria-labelledby="people-title">
            <h2 id="people-title" className="label text-white/45">
              people + papers
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="users" value={o.users} dot="bg-c5" />
              <StatTile label="active premium" value={o.active_subscriptions} dot="bg-c4" />
              <StatTile label="papers made" value={o.generated_papers} dot="bg-c1" />
              <StatTile label="usable questions" value={o.usable_questions} dot="bg-c2" hint="approved, with a picture" />
            </div>
          </section>

          <section aria-labelledby="bank-title">
            <h2 id="bank-title" className="label text-white/45">
              question bank by status
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {STATUSES.map((s) => (
                <StatTile key={s.key} label={s.label} value={o.questions?.[s.key] ?? 0} dot={s.dot} />
              ))}
            </div>
            <p className="mt-3 text-sm text-white/50">
              {o.subjects} subjects · {o.syllabuses} syllabuses · {o.exam_papers} exam papers · {o.source_documents} source files
            </p>
          </section>

          <section aria-labelledby="limits-title">
            <h2 id="limits-title" className="label text-white/45">
              free plan limits
            </h2>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <UsageMeter label="file storage" used={o.storage_bytes} limit={STORAGE_LIMIT} />
              <UsageMeter label="database" used={o.database_bytes} limit={DATABASE_LIMIT} />
            </div>
          </section>
        </div>
      )}
    </>
  );
}
