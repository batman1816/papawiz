import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { getAccount, hasEntitlement, isStaff, requireUser } from "@/lib/auth";
import { requireCatalog } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";
import { Head } from "@/features/generator/Head";
import { formatDate } from "@/features/papers/format";
import { NewCheck } from "@/features/marking/NewCheck";
import type { MyPaper, PickBoard } from "@/features/marking/PaperPicker";

export const metadata: Metadata = { title: "Check a solved paper" };
export const maxDuration = 300;

type PaperRow = { id: string; title: string; total_marks: number; created_at: string; generated_paper_items: Array<{ count: number }> };

export default async function NewCheckPage() {
  const user = await requireUser("/check/new");
  const account = await getAccount();
  if (!(hasEntitlement(account, "ai.grading") || isStaff(account))) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        <Head label="check my solved paper · premium" color="var(--color-c2)" title="this one's premium 💎" sticker="gem" actions={<ButtonLink href="/pricing">see premium →</ButtonLink>}>
          marking solved papers uses the ai, so it comes with premium.
        </Head>
      </div>
    );
  }

  const supabase = await createClient();
  const [catalog, papers] = await Promise.all([
    requireCatalog(),
    supabase
      .from("generated_papers")
      .select("id, title, total_marks, created_at, generated_paper_items(count)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  // a failed read must not look like "you have no papers": show the error page instead
  if (papers.error) throw new Error(papers.error.message);

  const boards: PickBoard[] = catalog.map((b) => ({
    id: b.id,
    short: b.short_name ?? b.name,
    qualifications: b.qualifications.map((q) => ({
      id: q.id,
      name: q.name,
      syllabuses: q.syllabuses.map((s) => ({ id: s.id, code: s.code, subject: s.subject.name, versionId: s.version_id, questions: s.questions })),
    })),
  }));
  const mine: MyPaper[] = ((papers.data ?? []) as unknown as PaperRow[])
    .map((p) => ({ id: p.id, title: p.title, marks: p.total_marks, questions: p.generated_paper_items[0]?.count ?? 0, created: formatDate(p.created_at) }))
    .filter((p) => p.questions > 0);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head label="check my solved paper" color="var(--color-c2)" title="new check" sticker="pencil" small>
        pick the paper, say it&apos;s ok to send your photos, then add the pages.
      </Head>
      <NewCheck boards={boards} mine={mine} />
    </div>
  );
}
