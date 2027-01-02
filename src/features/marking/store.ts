import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { StoreError, toStoreError } from "@/features/ai/store";
import { BUCKET } from "./bucket";
import type { SubmissionStatus } from "./types";

export { StoreError };
const PAGE_FILE = /^([1-9]|1[0-2])\.(jpg|png|webp)$/;

export type SubmissionRow = {
  id: string;
  label: string;
  status: SubmissionStatus;
  pageCount: number;
  reading: unknown;
  result: unknown;
  awarded: number | null;
  totalMarks: number | null;
  error: string | null;
  requestId: string | null;
  photosDeletedAt: string | null;
  expiresAt: string;
  createdAt: string;
  generatedPaperId: string | null;
  examPaperId: string | null;
};

export type FinishArgs = {
  requestId: string;
  ok: boolean;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  error: string | null;
};

/** Everything the marking flow needs from the database and storage. The real one is below; tests use a fake. */
export interface MarkingStore {
  get(id: string): Promise<SubmissionRow>;
  /** The questions with mark schemes (rpc marking_source). */
  source(id: string): Promise<unknown>;
  /** What the examiner report says, by the key of the question (rpc marking_notes). Fails where the notes aren't set up. */
  notes(id: string): Promise<unknown>;
  activeModel(): Promise<string | null>;
  /** How many page photos are in storage. */
  photoCount(id: string): Promise<number>;
  /** The photos (1-based page numbers) as data URLs, in the order asked. Throws when one is missing. */
  pageImages(id: string, pages: readonly number[]): Promise<string[]>;
  beginRequest(options: Record<string, unknown>): Promise<{ requestId: string; creditsLeft: number | null }>;
  /** Counts one AI step of this check (rpc marking_step). Fails when the check had more than it can need, or its request is closed. */
  countStep(id: string): Promise<void>;
  finishRequest(a: FinishArgs): Promise<void>;
  save(id: string, patch: { status?: SubmissionStatus; reading?: unknown; error?: string | null; requestId?: string | null }): Promise<void>;
  /** Result, awarded and total; sets the status to 'done' unless `keepStatus`. */
  saveResult(id: string, a: { result: unknown; awarded: number; total: number }, keepStatus?: boolean): Promise<void>;
  /** Removes the photos and sets photos_deleted_at. False when storage refused (the hourly job tries again). */
  deletePhotos(id: string): Promise<boolean>;
  /** Removes the photos and then the row. Throws when the photos could not be removed (the row is kept then). */
  deleteAll(id: string): Promise<void>;
}

type Failure = { code?: string; message?: string } | null;
function fail(error: NonNullable<Failure>): never {
  throw toStoreError(error);
}

const COLUMNS =
  "id, label, status, page_count, reading, result, awarded, total_marks, error, request_id, photos_deleted_at, expires_at, created_at, generated_paper_id, exam_paper_id";

const rowSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["uploading", "marking", "done", "failed", "expired"]),
  page_count: z.number(),
  reading: z.unknown(),
  result: z.unknown(),
  awarded: z.union([z.number(), z.string()]).nullable(),
  total_marks: z.number().nullable(),
  error: z.string().nullable(),
  request_id: z.string().nullable(),
  photos_deleted_at: z.string().nullable(),
  expires_at: z.string(),
  created_at: z.string(),
  generated_paper_id: z.string().nullable(),
  exam_paper_id: z.string().nullable(),
});

export function toRow(raw: unknown): SubmissionRow {
  const r = rowSchema.parse(raw);
  return {
    id: r.id,
    label: r.label,
    status: r.status,
    pageCount: r.page_count,
    reading: r.reading,
    result: r.result,
    awarded: r.awarded === null ? null : Number(r.awarded),
    totalMarks: r.total_marks,
    error: r.error,
    requestId: r.request_id,
    photosDeletedAt: r.photos_deleted_at,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    generatedPaperId: r.generated_paper_id,
    examPaperId: r.exam_paper_id,
  };
}

const beginSchema = z.object({ request_id: z.string(), credits_left: z.number().nullable() });

const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** The store on a signed-in Supabase client. Every call is limited to the caller's own rows and folder by the database. */
export function supabaseMarkingStore(supabase: SupabaseClient, userId: string): MarkingStore {
  const dir = (id: string) => `${userId}/${id}`;

  async function listPhotos(id: string): Promise<Array<{ page: number; name: string }>> {
    const { data, error } = await supabase.storage.from(BUCKET).list(dir(id), { limit: 100 });
    if (error) throw new StoreError(error.message, "storage");
    return (data ?? [])
      .map((f) => ({ page: PAGE_FILE.test(f.name) ? Number.parseInt(f.name, 10) : 0, name: f.name }))
      .filter((f) => f.page > 0)
      .sort((a, b) => a.page - b.page);
  }

  async function removePhotos(id: string): Promise<void> {
    const files = await listPhotos(id);
    if (files.length === 0) return;
    const { error } = await supabase.storage.from(BUCKET).remove(files.map((f) => `${dir(id)}/${f.name}`));
    if (error) throw new StoreError(error.message, "storage");
  }

  return {
    async get(id) {
      const { data, error } = await supabase.from("marking_submissions").select(COLUMNS).eq("id", id).maybeSingle();
      if (error) fail(error);
      if (!data) throw new StoreError("submission not found", "P0002");
      return toRow(data);
    },

    async source(id) {
      const { data, error } = await supabase.rpc("marking_source", { p_submission: id });
      if (error) fail(error);
      return data;
    },

    async notes(id) {
      const { data, error } = await supabase.rpc("marking_notes", { p_submission: id });
      if (error) fail(error);
      return data;
    },

    async activeModel() {
      const { data, error } = await supabase.rpc("ai_active_config", { p_purpose: "grade" });
      if (error) fail(error);
      const m = (data as { model?: unknown } | null)?.model;
      return typeof m === "string" && m.trim() ? m.trim() : null;
    },

    async photoCount(id) {
      return (await listPhotos(id)).length;
    },

    async pageImages(id, pages) {
      const files = await listPhotos(id);
      const out: string[] = [];
      for (const p of pages) {
        const f = files.find((x) => x.page === p);
        if (!f) throw new StoreError(`page ${p} is missing`, "missing_photo");
        const { data, error } = await supabase.storage.from(BUCKET).download(`${dir(id)}/${f.name}`);
        if (error || !data) throw new StoreError(error?.message ?? `page ${p} could not be opened`, "missing_photo");
        const bytes = Buffer.from(await data.arrayBuffer());
        out.push(`data:${MIME[f.name.split(".")[1]!] ?? "image/jpeg"};base64,${bytes.toString("base64")}`);
      }
      return out;
    },

    async beginRequest(options) {
      const { data, error } = await supabase.rpc("ai_begin_request", { p_source: null, p_kind: "grade", p_options: options });
      if (error) fail(error);
      const r = beginSchema.parse(data);
      return { requestId: r.request_id, creditsLeft: r.credits_left };
    },

    async countStep(id) {
      const { error } = await supabase.rpc("marking_step", { p_submission: id });
      // PGRST202: the function isn't in the database yet (migration 20270101000053)
      if (error && error.code !== "PGRST202") fail(error);
    },

    async finishRequest(a) {
      const { error } = await supabase.rpc("ai_finish_request", {
        p_request: a.requestId,
        p_ok: a.ok,
        p_provider: a.provider,
        p_model: a.model,
        p_input: a.inputTokens,
        p_output: a.outputTokens,
        p_latency: a.latencyMs,
        p_error: a.error,
      });
      if (error) fail(error);
    },

    async save(id, patch) {
      const row: Record<string, unknown> = {};
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.reading !== undefined) row.reading = patch.reading;
      if (patch.error !== undefined) row.error = patch.error === null ? null : patch.error.slice(0, 500);
      if (patch.requestId !== undefined) row.request_id = patch.requestId;
      const { error } = await supabase.from("marking_submissions").update(row).eq("id", id);
      if (error) fail(error);
    },

    async saveResult(id, a, keepStatus = false) {
      const row: Record<string, unknown> = { result: a.result, awarded: a.awarded, total_marks: a.total };
      if (!keepStatus) {
        row.status = "done";
        row.error = null;
      }
      const { error } = await supabase.from("marking_submissions").update(row).eq("id", id);
      if (error) fail(error);
    },

    async deletePhotos(id) {
      try {
        await removePhotos(id);
        const { error } = await supabase.from("marking_submissions").update({ photos_deleted_at: new Date().toISOString() }).eq("id", id);
        return !error;
      } catch {
        return false;
      }
    },

    async deleteAll(id) {
      await removePhotos(id);
      const { error } = await supabase.from("marking_submissions").delete().eq("id", id);
      if (error) fail(error);
    },
  };
}
