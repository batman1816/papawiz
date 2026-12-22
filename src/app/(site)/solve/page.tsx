import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Head } from "@/features/generator/Head";
import { SolveWorkspace } from "@/features/account/SolveWorkspace";
import { canUse } from "@/features/account/tools";
import { AI_FAIR_USE } from "@/features/billing/money";
import { formatDate } from "@/features/papers/format";
import { getAccount, requireUser } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Solve a paper with AI" };
// Generating worked solutions runs in batches that can take a while.
export const maxDuration = 300;

type Row = { id: string; title: string; total_marks: number; created_at: string; generated_paper_items: Array<{ count: number }> };

export default async function SolvePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const wanted = first(sp.paper);
  const user = await requireUser(wanted ? `/solve?paper=${encodeURIComponent(wanted)}` : "/solve");
  const account = await getAccount();
  const entitled = canUse(account, "ai.answers");

  const head = (
    <Head label="solve a paper · AI" color="var(--color-c4)" title="solve it with AI" sticker="brain">
      pick one of your papers and the AI writes step-by-step worked solutions under every mark scheme on your teacher copy. AI can be wrong, so check before you hand it out.
    </Head>
  );

  if (!entitled) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        {head}
        <section className="rounded-3xl bg-c4 p-7 text-black sm:p-9" aria-labelledby="locked-title">
          <p className="label text-black/70">premium tool</p>
          <h2 id="locked-title" className="mt-2 font-display text-4xl font-extrabold lowercase tracking-[-0.05em]">
            what it does
          </h2>
          <ul className="mt-4 space-y-2 text-[17px]">
            <li>✨ writes a worked solution for each question of your paper, one step at a time</li>
            <li>✨ puts them under the mark scheme on the teacher copy (students never see them)</li>
            <li>✨ costs 1 credit per question: premium has 200 a month</li>
            <li>✨ questions that need a diagram are skipped, the mark scheme still prints</li>
          </ul>
          <p className="mt-4 max-w-2xl text-sm text-black/70">{AI_FAIR_USE}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/upgrade" className="inline-flex h-12 items-center rounded-full bg-black px-6 text-base font-bold text-white transition-transform hover:-translate-y-0.5">
              get premium →
            </Link>
            <Link href="/pricing" className="inline-flex h-12 items-center rounded-full border border-black/30 px-6 text-base font-semibold hover:bg-black/10">
              see pricing
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("generated_papers")
    .select("id, title, total_marks, created_at, generated_paper_items(count)")
    .eq("user_id", user.id) // only my own, even if the account is staff
    .order("created_at", { ascending: false })
    .limit(50);
  const papers = (data ?? []) as unknown as Row[];
  const chosen = papers.find((p) => p.id === wanted) ?? papers[0] ?? null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      {head}
      {error ? (
        <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
          couldn&apos;t load your papers. refresh in a moment.
        </p>
      ) : !chosen ? (
        <div className="rounded-3xl border border-dashed border-white/20 px-6 py-16 text-center">
          <p className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">no papers to solve yet</p>
          <p className="mx-auto mt-2 max-w-md text-white/60">build a paper first, then come back here and the AI will solve it.</p>
          <div className="mt-6 flex justify-center">
            <ButtonLink href="/generate" size="lg">
              build a paper ✨
            </ButtonLink>
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <nav aria-label="your papers" className="min-w-0">
            <p className="label mb-3 text-white/45">your papers, newest first</p>
            <ul className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
              {papers.map((p) => {
                const on = p.id === chosen.id;
                return (
                  <li key={p.id}>
                    <Link
                      href={`/solve?paper=${p.id}`}
                      aria-current={on ? "page" : undefined}
                      className={cn(
                        "block rounded-2xl border px-4 py-3 transition-colors",
                        on ? "border-c4 bg-c4/10" : "border-white/10 bg-[#0d0d0d] hover:border-white/30",
                      )}
                    >
                      <span className="block truncate font-semibold">{p.title}</span>
                      <span className="text-sm text-white/55">
                        {p.total_marks} marks · {p.generated_paper_items[0]?.count ?? 0} questions · {formatDate(p.created_at)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="min-w-0">
            <SolveWorkspace key={chosen.id} paperId={chosen.id} title={chosen.title} />
            <p className="mt-3 text-[13px] text-white/45">{AI_FAIR_USE}</p>
          </div>
        </div>
      )}
    </div>
  );
}
