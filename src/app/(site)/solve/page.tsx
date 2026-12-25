import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Head } from "@/features/generator/Head";
import { SolveWorkspace } from "@/features/account/SolveWorkspace";
import { canUse } from "@/features/account/tools";
import { AI_FAIR_USE, AI_MONTHLY_CREDITS } from "@/features/billing/money";
import { PremiumLock } from "@/features/billing/PremiumLock";
import { formatDate } from "@/features/papers/format";
import { getUser, loadAccount, requireUser } from "@/lib/auth";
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
  // a link to one paper needs its owner; the plain page explains itself to visitors
  const user = wanted ? await requireUser(`/solve?paper=${encodeURIComponent(wanted)}`) : await getUser();
  const account = user ? await loadAccount() : null;
  const entitled = canUse(account, "ai.answers");

  const head = (
    <Head label="AI help" color="var(--color-c4)" title="solve it with AI" sticker="brain">
      pick one of your papers and the AI writes worked solutions for its teacher copy.
    </Head>
  );

  if (!user || !entitled) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        {head}
        <PremiumLock
          signedIn={Boolean(user)}
          next="/solve"
          points={[
            "a worked solution for each question of your paper, step by step",
            "printed under the mark scheme on the teacher copy, never on the student copy",
            `1 credit a question, and premium has ${AI_MONTHLY_CREDITS} credits a month`,
            "questions that need a diagram are skipped. they still get their mark scheme",
          ]}
        />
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
          <p className="mx-auto mt-2 max-w-md text-white/60">make a paper first, then come back and the AI will solve it.</p>
          <div className="mt-6 flex justify-center">
            <ButtonLink href="/generate" size="lg">
              make a paper <span aria-hidden="true">✨</span>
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
