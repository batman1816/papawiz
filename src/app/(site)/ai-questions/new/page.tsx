import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getUser, hasEntitlement, isStaff, loadAccount } from "@/lib/auth";
import { requireCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";
import { SOURCE_PAGE_SIZE, loadSourceCandidates, type SourcePage } from "@/features/aiq/data";
import { SourcePicker } from "@/features/aiq/SourcePicker";
import { AIQ_POINTS } from "@/features/aiq/types";
import { PremiumLock } from "@/features/billing/PremiumLock";
import { StartForm } from "@/features/aiq/StartForm";
import { findSyllabus, loadTree } from "@/features/generator/data";
import { qualLabel } from "@/features/generator/qual-label";
import { Head } from "@/features/generator/Head";
import { sourceLabel } from "@/features/papers/format";

/** The AI runs from this page (a server action): writing and then checking takes up to ~4 minutes. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Make new AI questions" };

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const select =
  "h-12 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 text-[15px] text-white focus:border-[var(--color-c4)] focus:outline-none focus:ring-4 focus:ring-[var(--color-c4)]/15";

export default async function NewAiQuestionsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const user = await getUser();
  const account = user ? await loadAccount() : null;
  const canMake = hasEntitlement(account, "ai.generate") || isStaff(account);

  if (!user || !canMake) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        <Head label="AI help" color="var(--color-c4)" title="ai questions" sticker="wand">
          ran out of questions? pick a past-paper one and the AI writes new ones like it.
        </Head>
        <PremiumLock signedIn={Boolean(user)} next="/ai-questions/new" points={AIQ_POINTS} />
      </div>
    );
  }

  const catalog = await requireCatalog();
  const syllabusId = first(sp.syllabus);
  const pick = findSyllabus(catalog, syllabusId);
  const live = catalog.flatMap((b) =>
    b.qualifications
      .map((q) => ({
        id: q.id,
        name: `${b.short_name ?? b.name} ${qualLabel(q.name)}`,
        syllabuses: q.syllabuses.filter((s) => s.questions > 0).map((s) => ({ id: s.id, text: `${s.subject.name} (${s.code})` })),
      }))
      .filter((q) => q.syllabuses.length > 0),
  );

  const topicParam = first(sp.topic);
  const page = Math.max(0, Math.min(500, Number.parseInt(first(sp.page) ?? "0", 10) || 0));
  const tree = pick ? (await loadTree(pick.syllabus.version_id)).filter((n) => n.questions > 0) : [];
  const topic = topicParam && GUID.test(topicParam) && tree.some((n) => n.id === topicParam) ? topicParam : null;

  let sources: SourcePage | null = null;
  let error: string | null = null;
  if (pick) {
    try {
      sources = await loadSourceCandidates(await createClient(), pick.syllabus.version_id, topic, page);
    } catch (e) {
      const code = (e as { code?: string }).code;
      error = code === "42501" ? "this is a premium feature." : "couldn't load the questions. refresh in a moment.";
    }
  }
  const code = pick?.syllabus.code ?? null;
  const items = (sources?.items ?? []).map((s) => ({
    id: s.id,
    marks: s.marks,
    preview: s.preview,
    label: sourceLabel(code, { year: s.year, series: s.series, paper: s.paper, variant: s.variant }, s.number),
  }));
  const pages = sources ? Math.max(1, Math.ceil(sources.total / SOURCE_PAGE_SIZE)) : 1;
  const href = (p: number) => `/ai-questions/new?${new URLSearchParams({ syllabus: pick!.syllabus.id, ...(topic ? { topic } : {}), page: String(p) }).toString()}`;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head label="AI help" color="var(--color-c4)" title="make new questions" sticker="wand" actions={<ButtonLink href="/ai-questions" variant="secondary">my AI questions</ButtonLink>}>
        pick a past-paper question and the AI writes new ones like it, with answers. questions with diagrams aren&apos;t here, because the AI can only read words.
      </Head>

      <StartForm button={pick ? "show questions" : "next"}>
        <div>
          <label htmlFor="aiq-syllabus" className="label mb-2 block text-white/55">1 · subject</label>
          <select id="aiq-syllabus" name="syllabus" defaultValue={pick?.syllabus.id ?? ""} className={select} required>
            <option value="" disabled>pick a subject…</option>
            {live.map((g) => (
              <optgroup key={g.id} label={g.name}>
                {g.syllabuses.map((s) => (
                  <option key={s.id} value={s.id}>{s.text}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="aiq-topic" className="label mb-2 block text-white/55">2 · topic</label>
          <select id="aiq-topic" name="topic" defaultValue={topic ?? ""} className={select} disabled={!pick} key={pick?.syllabus.id ?? "none"}>
            <option value="">{pick ? "all topics" : "pick a subject first"}</option>
            {tree.map((n) => (
              <option key={n.id} value={n.id}>
                {"\u00a0\u00a0".repeat(Math.min(n.depth, 4))}
                {n.code ? `${n.code} ` : ""}
                {n.title} ({n.questions})
              </option>
            ))}
          </select>
        </div>
      </StartForm>

      <section className="mt-8" aria-live="polite">
        {error ? (
          <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{error}</p>
        ) : pick && sources ? (
          <>
            <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">3 · pick a question</h2>
            <p className="mt-1 text-sm text-white/55">
              {sources.total === 0 ? "no questions without a diagram here. try another topic." : `${sources.total} question${sources.total === 1 ? "" : "s"} you can remake. page ${page + 1} of ${pages}.`}
            </p>
            <div className="mt-4">
              <SourcePicker items={items} />
            </div>
            {pages > 1 ? (
              <nav aria-label="pages" className="mt-6 flex items-center gap-3">
                {page > 0 ? <Link href={href(page - 1)} className="rounded-full border border-white/20 px-4 py-2.5 text-sm hover:bg-white/10">← newer</Link> : null}
                {page + 1 < pages ? <Link href={href(page + 1)} className="rounded-full border border-white/20 px-4 py-2.5 text-sm hover:bg-white/10">older →</Link> : null}
              </nav>
            ) : null}
          </>
        ) : syllabusId && !pick ? (
          <p role="status" className="rounded-2xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/10 px-4 py-3 text-sm text-[var(--color-c1)]">we couldn&apos;t find that subject. pick it again.</p>
        ) : null}
      </section>
    </div>
  );
}
