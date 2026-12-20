import { AdminHeader } from "@/features/admin/AdminHeader";
import { StatTile, UsageMeter } from "@/features/admin/Meter";
import { Notice } from "@/components/ui/misc";
import { requireStaff } from "@/lib/auth";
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
  await requireStaff("/admin");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_overview");
  const o = (data ?? null) as Overview | null;

  return (
    <>
      <AdminHeader section="overview" title="the numbers">
        what&apos;s going on across papawiz right now.
      </AdminHeader>

      {error || !o ? (
        <Notice tone="danger" role="alert" className="mt-8">
          couldn&apos;t load the overview just now. refresh in a minute.
        </Notice>
      ) : (
        <div className="mt-8 space-y-10">
          <section aria-labelledby="todo-title">
            <h2 id="todo-title" className="label text-white/45">
              needs you
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <StatTile label="premium requests waiting" value={o.pending_requests} dot="bg-c6" href="/admin/requests" />
              <StatTile label="new messages" value={o.new_messages} dot="bg-c2" href="/admin/messages" />
              <StatTile label="open review items" value={o.open_reviews} dot="bg-c3" href="/admin/review" />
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
              <StatTile label="usable questions" value={o.usable_questions} dot="bg-c2" hint="approved + has a printable crop" />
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
