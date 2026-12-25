/** The subject picker's list: board + level groups, and a search over all of them. Pure. */
import { qualLabel } from "./qual-label";

export type PickerSyllabus = { id: string; code: string; subject: string; questions: number };
export type PickerQualification = { id: string; name: string; syllabuses: PickerSyllabus[] };
export type PickerBoard = { id: string; name: string; short: string; qualifications: PickerQualification[] };

export type SubjectGroup = { id: string; label: string; ready: PickerSyllabus[]; waiting: PickerSyllabus[] };
export type SubjectHit = PickerSyllabus & { group: string };

const bySubject = (a: PickerSyllabus, b: PickerSyllabus) => a.subject.localeCompare(b.subject) || a.code.localeCompare(b.code);

/** One group per board and level ("Cambridge IGCSE"). Groups with nothing to build from yet come last. */
export function subjectGroups(boards: readonly PickerBoard[]): SubjectGroup[] {
  const groups = boards.flatMap((b) =>
    b.qualifications.map((q) => ({
      id: q.id,
      label: `${b.short} ${qualLabel(q.name)}`,
      ready: q.syllabuses.filter((s) => s.questions > 0).sort(bySubject),
      waiting: q.syllabuses.filter((s) => s.questions <= 0).sort(bySubject),
    })),
  );
  return groups.sort((a, b) => Number(b.ready.length > 0) - Number(a.ready.length > 0));
}

/** Every word must be in the code, the subject or the group name, so "0580", "physics" and "edexcel maths" all work. */
export function searchSubjects(groups: readonly SubjectGroup[], query: string): SubjectHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = groups.flatMap((g) =>
    [...g.ready, ...g.waiting]
      .filter((s) => {
        const text = `${s.code} ${s.subject} ${s.subject.toLowerCase().includes("mathematics") ? "maths" : ""} ${s.subject.toLowerCase().includes("information") ? "ict" : ""} ${g.label}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .map((s) => ({ ...s, group: g.label })),
  );
  return hits.sort((a, b) => Number(b.questions > 0) - Number(a.questions > 0));
}
