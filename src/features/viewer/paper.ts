import { paperName, sessionName, shortLevel, type LibraryFile } from "@/features/library/merge";
import { KIND_LABEL, type FileKind } from "@/features/library/parse-name";

/** What the viewer needs to know about one paper. Pure, so it can be tested. */
export type FileRow = {
  id: string; file_name: string; kind: FileKind; syllabus_id: string | null; year: number | null; series: string | null; paper_number: string | null; variant: string | null;
};
export type Crumb = { text: string; href: string };
export type ViewerPaper = {
  subject: string;
  /** "paper 42" */
  name: string;
  year: number | null;
  session: string;
  crumbs: Crumb[];
  doc: { id: string; kind: FileKind; label: string; src: string };
  /** The other half of the pair, when we have it. */
  questionPaperId: string | null;
  markSchemeId: string | null;
  /** Editors also see the tools that are still being built. */
  staff: boolean;
};
type Subject = { code: string; subject: string; qual: string } | null;

export function levelName(qual: string): string {
  if (/gcse/i.test(qual)) return "igcse";
  if (/o level/i.test(qual)) return "o level";
  return /a level/i.test(qual) ? "a level" : shortLevel(qual).toLowerCase();
}

export function crumbsFor(s: Subject, year: number | null, series: string | null): Crumb[] {
  if (!s) return [{ text: "past papers", href: "/past-papers" }];
  const here = `/past-papers/${encodeURIComponent(s.code)}`;
  const crumbs = [
    { text: levelName(s.qual), href: `/past-papers?q=${encodeURIComponent(shortLevel(s.qual))}` },
    { text: s.subject.toLowerCase(), href: here },
  ];
  if (year) crumbs.push({ text: String(year), href: `${here}?year=${year}` });
  if (year && series) crumbs.push({ text: sessionName(series).toLowerCase().replaceAll(" / ", "/"), href: `${here}?year=${year}#s-${year}-${series}` });
  return crumbs;
}

/** The same paper's file of another kind: same subject (the list is one subject's), year, session, paper and variant. */
export function partner(files: ReadonlyArray<Omit<LibraryFile, "file_name">>, of: FileRow, kind: FileKind): string | null {
  if (of.kind === kind) return of.id;
  if (!of.paper_number) return null;
  return (
    files.find(
      (f) => f.kind === kind && f.year === of.year && f.series === of.series && f.paper_number === of.paper_number && (f.variant ?? "") === (of.variant ?? ""),
    )?.id ?? null
  );
}

export function viewerPaper(file: FileRow, subject: Subject, files: ReadonlyArray<Omit<LibraryFile, "file_name">>, staff: boolean): ViewerPaper {
  return {
    subject: subject?.subject ?? "past paper",
    name: file.paper_number ? paperName(subject?.code ?? "", file.paper_number, file.variant).replace(/^Paper/, "paper") : (subject?.subject.toLowerCase() ?? "past paper"),
    year: file.year,
    session: file.series ? sessionName(file.series) : "",
    crumbs: crumbsFor(subject, file.year, file.series),
    doc: { id: file.id, kind: file.kind, label: KIND_LABEL[file.kind], src: `/past-papers/file/${file.id}/pdf` },
    questionPaperId: partner(files, file, "question_paper"),
    markSchemeId: partner(files, file, "mark_scheme"),
    staff,
  };
}
