import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";
import { Builder } from "@/features/generator/Builder";
import { findSyllabus, loadPoolRows, loadQuestionTypes, loadSources, loadTree } from "@/features/generator/data";
import { Head } from "@/features/generator/Head";
import { findOpenPaper } from "@/features/generator/open-paper";
import { toLitePool } from "@/features/generator/estimate";
import { summarisePool, toCandidateUnits } from "@/features/generator/pool";
import { buildTreeIndex } from "@/features/generator/tree";
import { SyllabusPicker, type PickerBoard } from "@/features/generator/SyllabusPicker";

export const metadata: Metadata = { title: "Build a paper" };

export default async function GeneratePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const syllabusId = first(sp.syllabus);
  const kind = first(sp.kind) === "worksheet" ? "worksheet" : "exam";
  const link = { year: first(sp.year), session: first(sp.session), paper: first(sp.paper), variant: first(sp.variant) };
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(link).filter((e): e is [string, string] => Boolean(e[1]))), ...(syllabusId ? { syllabus: syllabusId } : {}), ...(kind === "worksheet" ? { kind } : {}) }).toString();
  await requireUser(query ? `/generate?${query}` : "/generate");
  const catalog = await getCatalog();
  const pick = findSyllabus(catalog, syllabusId);

  if (pick && pick.syllabus.questions > 0) {
    const versionId = pick.syllabus.version_id;
    const [tree, sources, types, rows] = await Promise.all([
      loadTree(versionId),
      loadSources(versionId),
      loadQuestionTypes(),
      loadPoolRows(versionId).catch(() => []),
    ]);
    const papers = sources.map((s) => ({ year: s.year, sessionId: s.session_id, series: s.series, paper_number: s.paper_number, variant: s.variant, questions: s.questions }));
    const open = findOpenPaper(papers, link);
    const summary = summarisePool(toCandidateUnits(rows));
    const lite = toLitePool(rows, buildTreeIndex(tree).indexOf, types.map((t) => t.id));
    const typeList = types
      .filter((t) => summary.types[t.id])
      .map((t) => ({ id: t.id, name: t.name, questions: summary.types[t.id]!.questions, marks: summary.types[t.id]!.marks }));
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
        <Head label={`build a paper · ${pick.syllabus.code} ${pick.syllabus.subject.name.toLowerCase()}`} color="var(--color-c2)" title="cook a paper" sticker="wand">
          {pick.qualification.name.toLowerCase()} · {summary.questions.toLocaleString("en-IN")} real questions ready. a few taps and it&apos;s yours.
        </Head>
        <Builder
          initialKind={kind}
          syllabus={{
            id: pick.syllabus.id,
            code: pick.syllabus.code,
            subject: pick.syllabus.subject.name,
            qualification: pick.qualification.name,
            board: pick.board.short_name ?? pick.board.name,
            questions: pick.syllabus.questions,
          }}
          tree={tree.map((n) => ({ id: n.id, parent_id: n.parent_id, code: n.code, title: n.title, questions: n.questions, depth: n.depth }))}
          key={open ? `${open.sessionId}|${open.paper_number}|${open.variant}` : "builder"}
          open={open}
          sources={papers}
          types={typeList}
          pool={{ questions: summary.questions, marks: summary.marks, used: summary.used }}
          lite={lite}
        />
      </div>
    );
  }

  const boards: PickerBoard[] = catalog.map((b) => ({
    id: b.id,
    name: b.name,
    short: b.short_name ?? b.name,
    qualifications: b.qualifications.map((q) => ({
      id: q.id,
      name: q.name,
      syllabuses: q.syllabuses.map((s) => ({ id: s.id, code: s.code, subject: s.subject.name, questions: s.questions, years: s.years })),
    })),
  }));
  const live = boards.reduce((a, b) => a + b.qualifications.reduce((x, q) => x + q.syllabuses.filter((s) => s.questions > 0).length, 0), 0);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 md:px-6">
      <Head label="build a paper · step 1 of 4" color="var(--color-c2)" title="pick your syllabus" sticker="books">
        board, level, subject. then topics, marks and the vibe. that&apos;s it.
      </Head>
      {pick ? (
        <p role="status" className="mb-6 rounded-2xl border border-[var(--color-c1)]/40 bg-[var(--color-c1)]/10 px-4 py-3 text-sm text-[var(--color-c1)]">
          {pick.syllabus.code} {pick.syllabus.subject.name.toLowerCase()} questions are dropping soon. pick another one for now, or check back in a bit.
        </p>
      ) : live === 0 && boards.length > 0 ? (
        <p role="status" className="mb-6 rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm text-white/70">
          the question bank is filling up right now 🔥 syllabuses light up the moment their questions land.
        </p>
      ) : null}
      <SyllabusPicker kind={kind} boards={boards} initial={pick ? { boardId: pick.board.id, qualificationId: pick.qualification.id, syllabusId: pick.syllabus.id } : undefined} />
    </div>
  );
}
