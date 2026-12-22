import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { getAccount, hasEntitlement, isStaff, requireUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { createClient } from "@/lib/supabase/server";
import { SOURCE_PAGE_SIZE, loadSourceCandidates, type SourcePage } from "@/features/aiq/data";
import { SourcePicker } from "@/features/aiq/SourcePicker";
import { findSyllabus, loadTree } from "@/features/generator/data";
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
  await requireUser("/ai-questions/new");
  const account = await getAccount();
  const canMake = hasEntitlement(account, "ai.generate") || isStaff(account);

  if (!canMake) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        <Head label="premium · ai questions" color="var(--color-c4)" title="make new ones" sticker="wand">
          pick a past-paper question and the ai writes new ones like it: new numbers, any marks you want, with a mark scheme.
        </Head>
        <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6 md:p-8">
          <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em]">this is a premium thing 💎</p>
          <p className="mt-2 max-w-xl text-sm text-white/65">premium unlocks the ai question maker, worked solutions and marking your students&apos; photos.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href="/upgrade">see premium</ButtonLink>
            <ButtonLink href="/ai-questions" variant="secondary">my ai questions</ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  const catalog = await getCatalog();
  const syllabusId = first(sp.syllabus);
  const pick = findSyllabus(catalog, syllabusId);
  const live = catalog.flatMap((b) =>
    b.qualifications.flatMap((q) => q.syllabuses.filter((s) => s.questions > 0).map((s) => ({ id: s.id, text: `${b.short_name ?? b.name} · ${q.name} · ${s.code} ${s.subject.name}` }))),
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
      <Head label="premium · ai questions" color="var(--color-c4)" title="make new ones" sticker="wand" actions={<ButtonLink href="/ai-questions" variant="secondary">my ai questions</ButtonLink>}>
        pick a syllabus and a topic, then a past-paper question. the ai writes new ones like it, with answers and a mark scheme. questions with diagrams are left out, because the ai can only read words.
      </Head>

      <form method="get" action="/ai-questions/new" className="grid gap-4 rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 md:grid-cols-[1fr_1fr_auto] md:items-end md:p-6">
        <div>
          <label htmlFor="aiq-syllabus" className="label mb-2 block text-white/55">1 · syllabus</label>
          <select id="aiq-syllabus" name="syllabus" defaultValue={pick?.syllabus.id ?? ""} className={select} required>
            <option value="" disabled>pick a syllabus…</option>
            {live.map((s) => (
              <option key={s.id} value={s.id}>{s.text}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="aiq-topic" className="label mb-2 block text-white/55">2 · topic</label>
          <select id="aiq-topic" name="topic" defaultValue={topic ?? ""} className={select} disabled={!pick} key={pick?.syllabus.id ?? "none"}>
            <option value="">{pick ? "all topics" : "pick a syllabus first"}</option>
            {tree.map((n) => (
              <option key={n.id} value={n.id}>
                {"\u00a0\u00a0".repeat(Math.min(n.depth, 4))}
                {n.code ? `${n.code} ` : ""}
                {n.title} ({n.questions})
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="h-12 rounded-full bg-[var(--color-c4)] px-6 font-semibold text-black hover:brightness-110">
          {pick ? "show questions" : "next"}
        </button>
        {pick ? <p className="text-[13px] text-white/45 md:col-span-3">pick a different syllabus, then press the button: the topic list changes with it.</p> : null}
      </form>

      <section className="mt-8" aria-live="polite">
        {error ? (
          <p role="alert" className="rounded-2xl border border-[var(--color-c3)]/40 bg-[var(--color-c3)]/10 px-4 py-3 text-sm text-[#ffb3b3]">{error}</p>
        ) : pick && sources ? (
          <>
            <h2 className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">3 · pick a question</h2>
            <p className="mt-1 text-sm text-white/55">
              {sources.total === 0 ? "no questions here without a diagram. try another topic." : `${sources.total} question${sources.total === 1 ? "" : "s"} you can remake. page ${page + 1} of ${pages}.`}
            </p>
            <div className="mt-4">
              <SourcePicker items={items} />
            </div>
            {pages > 1 ? (
              <nav aria-label="pages" className="mt-6 flex items-center gap-3">
                {page > 0 ? <Link href={href(page - 1)} className="rounded-full border border-white/20 px-4 py-2 text-sm hover:bg-white/10">← newer</Link> : null}
                {page + 1 < pages ? <Link href={href(page + 1)} className="rounded-full border border-white/20 px-4 py-2 text-sm hover:bg-white/10">older →</Link> : null}
              </nav>
            ) : null}
          </>
        ) : syllabusId && !pick ? (
          <p role="status" className="rounded-2xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/10 px-4 py-3 text-sm text-[var(--color-c1)]">we couldn&apos;t find that syllabus. pick it again.</p>
        ) : null}
      </section>
    </div>
  );
}
