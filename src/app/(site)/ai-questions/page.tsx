import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { getAccount, hasEntitlement, isStaff, requireUser } from "@/lib/auth";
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
  await requireUser(edit ? `/ai-questions?edit=${encodeURIComponent(edit)}` : "/ai-questions");
  const supabase = await createClient();
  const account = await getAccount();
  const canMake = hasEntitlement(account, "ai.generate") || isStaff(account);

  let items: AiqListItem[] = [];
  let failed = false;
  try {
    items = await loadMyQuestions(supabase);
  } catch {
    failed = true;
  }
  const { data: paperRows } = await supabase.from("generated_papers").select("id, title").order("created_at", { ascending: false }).limit(100);
  const papers = ((paperRows ?? []) as Array<{ id: string; title: string }>).map((p) => ({ id: p.id, title: p.title }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head
        label="premium · ai questions"
        color="var(--color-c4)"
        title="your ai questions"
        sticker="wand"
        actions={<ButtonLink href="/ai-questions/new">make new ones ✨</ButtonLink>}
      >
        new questions the ai wrote from past-paper ones, each with answers and a mark scheme. fix them, add them to a paper, or tick a few and make a worksheet.
        {canMake ? null : <span className="mt-2 block text-sm text-white/55">making new ones is a premium thing. you can still edit, use and delete the ones you have.</span>}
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
