import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui/misc";
import { Builder } from "@/features/generator/Builder";
import { findSyllabus, loadPoolRows, loadQuestionTypes, loadSources, loadTree } from "@/features/generator/data";
import { toLitePool } from "@/features/generator/estimate";
import { Head } from "@/features/generator/Head";
import { findOpenPaper, generateHref } from "@/features/generator/open-paper";
import { sourceLabel } from "@/features/generator/pick";
import { summarisePool, toCandidateUnits } from "@/features/generator/pool";
import { qualLabel } from "@/features/generator/qual-label";
import type { PickerBoard } from "@/features/generator/subjects";
import { SyllabusPicker } from "@/features/generator/SyllabusPicker";
import { buildTreeIndex } from "@/features/generator/tree";
import { requireUser } from "@/lib/auth";
import { getCatalog } from "@/lib/public-data";
import { first, type SearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "Make a paper" };

const wrap = "mx-auto w-full max-w-6xl px-4 pb-10 md:px-6 md:pb-16";
const inline = "inline-block py-1.5 font-semibold text-c6 underline underline-offset-4";

export default async function GeneratePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  await requireUser(generateHref(sp));
  const kind = first(sp.kind) === "worksheet" ? "worksheet" : "exam";
  const link = { year: first(sp.year), session: first(sp.session), paper: first(sp.paper), variant: first(sp.variant) };
  // The list comes back empty when the database didn't answer, so ask once more before giving up.
  let catalog = await getCatalog();
  if (catalog.length === 0) catalog = await getCatalog();
  const pick = findSyllabus(catalog, first(sp.syllabus));

  if (pick && pick.syllabus.questions > 0) {
    const versionId = pick.syllabus.version_id;
    const [tree, sources, types, rows] = await Promise.all([
      loadTree(versionId),
      loadSources(versionId),
      loadQuestionTypes(),
      loadPoolRows(versionId).catch(() => null),
    ]);
    const papers = sources.map((s) => ({ year: s.year, sessionId: s.session_id, series: s.series, paper_number: s.paper_number, variant: s.variant, questions: s.questions }));
    const open = findOpenPaper(papers, link);
    const summary = summarisePool(toCandidateUnits(rows ?? []));
    const lite = toLitePool(rows ?? [], buildTreeIndex(tree).indexOf, types.map((t) => t.id));
    const typeList = types
      .filter((t) => summary.types[t.id])
      .map((t) => ({ id: t.id, name: t.name, questions: summary.types[t.id]!.questions, marks: summary.types[t.id]!.marks }));
    const subject = `${pick.syllabus.code} ${pick.syllabus.subject.name.toLowerCase()}`;
    const again = generateHref({ syllabus: pick.syllabus.id, kind: kind === "worksheet" ? kind : undefined });
    return (
      <div className={wrap}>
        {open ? (
          <Head tight small label={`past paper · ${subject}`} color="var(--color-c1)" title={sourceLabel({ year: open.year, session: open.series, paper: open.paper_number, variant: open.variant })} sticker="books">
            this past paper is open.{" "}
            <Link href="/past-papers" className={inline}>choose another past paper</Link> or{" "}
            <Link href={again} className={inline}>make a new one</Link>
          </Head>
        ) : (
          <Head tight small label={`${subject} · ${pick.board.short_name ?? pick.board.name} ${qualLabel(pick.qualification.name)}`} color="var(--color-c2)" title="make a paper" sticker="wand">
            made from real past-paper questions.{" "}
            <Link href={generateHref({ kind: kind === "worksheet" ? kind : undefined })} className={inline}>change subject</Link>
          </Head>
        )}
        {link.year && !open ? (
          <Notice tone="warn" role="status" className="mb-5">
            we don&apos;t have that past paper, so this is a new paper instead. <Link href="/past-papers" className="font-semibold underline underline-offset-4">see the past papers we have</Link>
          </Notice>
        ) : null}
        {rows ? (
          <Builder
            key={open ? `${open.sessionId}|${open.paper_number}|${open.variant}` : `${pick.syllabus.id}|${kind}`}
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
            open={open}
            sources={papers}
            types={typeList}
            pool={{ questions: summary.questions, marks: summary.marks, used: summary.used }}
            lite={lite}
          />
        ) : (
          <Notice tone="danger" role="alert">we couldn&apos;t load the questions just now. refresh in a moment.</Notice>
        )}
      </div>
    );
  }

  if (catalog.length === 0) {
    return (
      <div className={wrap}>
        <Head tight small label="something went wrong" color="var(--color-c2)" title="make a paper" sticker="wand" />
        <Notice tone="danger" role="alert">
          we couldn&apos;t load the subjects just now. your link is safe.{" "}
          {/* a plain link, so the whole page loads again */}
          <a href={generateHref(sp)} className="inline-block py-2 font-semibold underline underline-offset-4">try again</a>
        </Notice>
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
      syllabuses: q.syllabuses.map((s) => ({ id: s.id, code: s.code, subject: s.subject.name, questions: s.questions })),
    })),
  }));

  return (
    <div className={wrap}>
      <Head tight small label={kind === "worksheet" ? "make a worksheet" : "make a paper"} color="var(--color-c2)" title="pick your subject" sticker="books" />
      {pick ? (
        <Notice tone="warn" role="status" className="mb-5">
          {pick.syllabus.code} {pick.syllabus.subject.name.toLowerCase()} isn&apos;t ready yet. pick another subject for now.
        </Notice>
      ) : first(sp.syllabus) ? (
        <Notice tone="warn" role="status" className="mb-5">we don&apos;t know the subject in that link. pick it here instead.</Notice>
      ) : null}
      <SyllabusPicker kind={kind} boards={boards} initialGroup={pick?.qualification.id} />
    </div>
  );
}
