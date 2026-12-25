import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getUser, hasEntitlement, isStaff, loadAccount, requireUser } from "@/lib/auth";
import { AIQ_POINTS } from "@/features/aiq/types";
import { PremiumLock } from "@/features/billing/PremiumLock";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";
import { AiQuestionsList } from "@/features/aiq/AiQuestionsList";
import { loadMyQuestions } from "@/features/aiq/data";
import type { AiqListItem } from "@/features/aiq/types";
import { Head } from "@/features/generator/Head";

export const metadata: Metadata = { title: "My AI questions" };

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AiQuestionsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const edit = first(sp.edit);
  const user = edit ? await requireUser(`/ai-questions?edit=${encodeURIComponent(edit)}`) : await getUser();
  if (!user) return <Locked signedIn={false} />;
  const supabase = await createClient();
  const account = await loadAccount();
  const canMake = hasEntitlement(account, "ai.generate") || isStaff(account);

  let items: AiqListItem[] = [];
  let failed = false;
  try {
    items = await loadMyQuestions(supabase);
  } catch {
    failed = true;
  }
  if (!canMake && !failed && items.length === 0) return <Locked signedIn />;
  const { data: paperRows } = await supabase.from("generated_papers").select("id, title").order("created_at", { ascending: false }).limit(100);
  const papers = ((paperRows ?? []) as Array<{ id: string; title: string }>).map((p) => ({ id: p.id, title: p.title }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head
        label="AI help"
        color="var(--color-c4)"
        title="your ai questions"
        sticker="wand"
        actions={canMake ? <ButtonLink href="/ai-questions/new">make new questions <span aria-hidden="true">✨</span></ButtonLink> : null}
      >
        add them to a paper, or tick a few to make a worksheet. the AI can be wrong, so read each question and its answer first.
        {canMake ? null : (
          <span className="mt-2 block">
            making new ones needs premium.{" "}
            <Link href="/upgrade" className="font-semibold text-c6 underline underline-offset-4">
              get premium
            </Link>
          </span>
        )}
      </Head>
      {failed ? (
        <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">
          couldn&apos;t load your questions. refresh in a moment.
        </p>
      ) : (
        <AiQuestionsList items={items} papers={papers} editId={edit && GUID.test(edit) ? edit : null} />
      )}
    </div>
  );
}

function Locked({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head label="AI help" color="var(--color-c4)" title="ai questions" sticker="wand">
        ran out of questions? pick a past-paper one and the AI writes new ones like it.
      </Head>
      <PremiumLock signedIn={signedIn} next="/ai-questions" points={AIQ_POINTS} />
    </div>
  );
}
