import { paperName, sessionName, shortLevel } from "@/features/library/merge";
import { KIND_LABEL, type FileKind } from "@/features/library/parse-name";
import type { Boundary } from "./grades";
import { toMock, type Mock, type MockRow } from "./mock";

/** What the viewer needs to know about one paper. Pure, so it can be tested. */
export type FileRow = {
  id: string; file_name: string; kind: FileKind; syllabus_id: string | null; year: number | null; series: string | null; paper_number: string | null; variant: string | null;
};
/** What the database function `paper_view` answers (the parts used here). */
export type PaperView = {
  file: FileRow;
  /** The two files of this paper that this reader may see. */
  question_paper: FileRow | null;
  mark_scheme: FileRow | null;
  /** The paper itself, whatever file it is in: "0625|2023|May/Jun|4|2". Null without a paper number. */
  paper_key: string | null;
  code: string | null;
  subject: string | null;
  level: string | null;
  duration_minutes: number | null;
  total_marks: number | null;
  boundaries: Boundary[];
  /** Null for visitors. `mock` is the one that is running, which can be on another paper. */
  me: { done_at: string | null; bookmarked_at: string | null; mock: MockRow | null } | null;
};
export type Me = { done: boolean; saved: boolean };
export type Crumb = { text: string; href: string };
export type Doc = { id: string; kind: FileKind; label: string; src: string };
export type ViewerPaper = {
  subject: string;
  /** "paper 42" */
  name: string;
  year: number | null;
  session: string;
  crumbs: Crumb[];
  /** The paper that fills the page. A mark scheme only when we don't have its question paper. */
  doc: Doc;
  /** Its mark scheme, which opens beside it. */
  scheme: Doc | null;
  /** The link was to the mark scheme itself. */
  startOnScheme: boolean;
  /** What done, saved and grades belong to. Booklets have none. */
  key: string | null;
  boundaries: Boundary[];
  /** The board's own PDF of grade boundaries for this session. */
  thresholds: string | null;
  /** Time and total marks. Null: nobody knows, so the student is asked. */
  minutes: number | null;
  marks: number | null;
  /** The mock that is running, on this paper or another one. */
  mock: Mock | null;
  /** The newest mock on this paper that is over. */
  lastMock: Mock | null;
  /** Null: not signed in. */
  me: Me | null;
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

/** Where drawings on a file belong. Null: it can't be drawn on. */
export const sideOf = (kind: FileKind) => (kind === "question_paper" ? "qp" : kind === "mark_scheme" ? "ms" : null);

const docOf = (f: FileRow): Doc => ({ id: f.id, kind: f.kind, label: KIND_LABEL[f.kind], src: `/past-papers/file/${f.id}/pdf` });

export function viewerPaper(view: PaperView, { thresholds = null, lastMock = null }: { thresholds?: string | null; lastMock?: MockRow | null } = {}): ViewerPaper {
  const { file, me } = view;
  const subject: Subject = view.code && view.subject ? { code: view.code, subject: view.subject, qual: view.level ?? "" } : null;
  const questions = file.kind === "mark_scheme" ? view.question_paper : null;
  const scheme = file.kind === "mark_scheme" && !questions ? null : view.mark_scheme;
  return {
    subject: subject?.subject ?? "past paper",
    name: file.paper_number ? paperName(subject?.code ?? "", file.paper_number, file.variant).replace(/^Paper/, "paper") : (subject?.subject.toLowerCase() ?? "past paper"),
    year: file.year,
    session: file.series ? sessionName(file.series) : "",
    crumbs: crumbsFor(subject, file.year, file.series),
    doc: docOf(questions ?? file),
    scheme: scheme ? docOf(scheme) : null,
    startOnScheme: questions !== null,
    key: view.paper_key,
    boundaries: view.boundaries,
    thresholds,
    minutes: view.duration_minutes,
    marks: view.total_marks,
    mock: me?.mock ? toMock(me.mock) : null,
    lastMock: lastMock && toMock(lastMock),
    me: me && { done: me.done_at !== null, saved: me.bookmarked_at !== null },
  };
}
