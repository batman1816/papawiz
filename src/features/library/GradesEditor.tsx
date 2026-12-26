import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import type { Boundary } from "@/features/viewer/grades";
import { removeGradesAction, saveFactsAction, saveGradesAction } from "./actions";

export type SavedBoundary = Boundary & { id: string; applies_to: string };

/** The grade boundaries of one question paper: what is there, and a form to add or replace them. */
export function GradesEditor({ fileId, saved, canEdit }: { fileId: string; saved: SavedBoundary[]; canEdit: boolean }) {
  const id = (k: string) => `${k}-${fileId}`;
  return (
    <details className="mt-4 rounded-2xl border border-white/10 p-4">
      <summary className="cursor-pointer text-sm font-semibold">grade boundaries {saved.length ? `(${saved.length})` : "(none yet)"}</summary>
      {saved.map((b) => (
        <ActionForm key={b.id} action={removeGradesAction} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-sm">
          <input type="hidden" name="id" value={b.id} />
          <p className="min-w-0">
            <b>{b.scope === "paper" ? "this paper" : `all papers together${b.option ? ` ${b.option}` : ""}${b.papers ? ` (${b.papers.join(", ")})` : ""}`}</b>, out of {b.max_mark}: {b.grades.map((g) => `${g.grade} ${g.min}`).join(", ")}
          </p>
          <SubmitButton size="sm" variant="ghost" disabled={!canEdit}>remove</SubmitButton>
        </ActionForm>
      ))}
      <ActionForm action={saveGradesAction} className="mt-4">
        <input type="hidden" name="id" value={fileId} />
        <p className="mb-3 text-sm text-white/70">copy these from the exam board&apos;s own list. students see them as official, so never guess.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="they are for" htmlFor={id("scope")}>
            <Select id={id("scope")} name="scope" defaultValue="paper">
              <option value="paper">this paper only</option>
              <option value="combined">all papers together</option>
            </Select>
          </Field>
          <Field label="max mark" htmlFor={id("max")}><Input id={id("max")} name="max" inputMode="numeric" required placeholder="80" /></Field>
          <Field label="grades and their lowest marks" htmlFor={id("grades")} className="sm:col-span-2"><Textarea id={id("grades")} name="grades" required rows={2} className="min-h-16" placeholder="A* 72, A 60, B 48, C 36" /></Field>
          <Field label="option code (all papers only)" htmlFor={id("option")} hint="if the board gives one."><Input id={id("option")} name="option" placeholder="BX" /></Field>
          <Field label="papers in it (all papers only)" htmlFor={id("papers")} hint="empty means every paper of this session."><Input id={id("papers")} name="papers" placeholder="22, 42, 62" /></Field>
        </div>
        <SubmitButton className="mt-3" variant="secondary" disabled={!canEdit}>save grade boundaries</SubmitButton>
      </ActionForm>
    </details>
  );
}

export type PaperFacts = { paper_key: string; duration_minutes: number | null; total_marks: number | null };

/** The time and total marks a mock uses. */
export function FactsEditor({ fileId, facts, canEdit }: { fileId: string; facts: PaperFacts | undefined; canEdit: boolean }) {
  return (
    <details className="mt-4 rounded-2xl border border-white/10 p-4">
      <summary className="cursor-pointer text-sm font-semibold">time and marks for mocks {facts ? "(set by you)" : ""}</summary>
      <ActionForm action={saveFactsAction} className="mt-4">
        <input type="hidden" name="id" value={fileId} />
        <p className="mb-3 text-sm text-white/70">only needed when they are missing or wrong. empty means we use what the question bank knows, and if that is empty too, the student is asked.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="minutes" htmlFor={`minutes-${fileId}`}><Input id={`minutes-${fileId}`} name="minutes" inputMode="numeric" defaultValue={facts?.duration_minutes ?? ""} placeholder="75" /></Field>
          <Field label="total marks" htmlFor={`marks-${fileId}`}><Input id={`marks-${fileId}`} name="marks" inputMode="numeric" defaultValue={facts?.total_marks ?? ""} placeholder="80" /></Field>
        </div>
        <SubmitButton className="mt-3" variant="secondary" disabled={!canEdit}>save time and marks</SubmitButton>
      </ActionForm>
    </details>
  );
}
