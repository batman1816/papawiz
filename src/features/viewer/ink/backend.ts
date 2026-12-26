import { createClient } from "@/lib/supabase/client";
import { readMarks } from "./marks";
import type { Backend, PageId, SaveAnswer, SavedPage } from "./store";

const refused = (message: string, signIn?: boolean): SaveAnswer => ({ ok: false, why: "refused", message, signIn });
const FULL: Record<string, string> = {
  page: "this page is full of drawings. rub something out and it saves again.",
  paper: "you can draw on 60 pages of one paper, and you did. clear one to use this one.",
  total: "your drawings are full. clear some pages on older papers first.",
  site: "we have no room for new drawings right now. download your PDF to keep them.",
};

/**
 * Drawings go straight from the browser to the database, which only lets people at their own. What couldn't be saved waits on
 * this device, under the account's id so that nobody else who signs in here gets it.
 */
export function inkBackend(key: string): Backend {
  let place: string | null = null;
  return {
    async load() {
      const db = createClient();
      const { data } = await db.auth.getSession();
      if (data.session) place = `papawiz.ink.${data.session.user.id}.${key}`;
      const { data: rows, error } = await db.from("paper_annotations").select("document, page, strokes, revision").eq("paper_key", key);
      if (error) throw error;
      return rows.map((r) => ({ id: `${r.document}:${r.page}` as PageId, marks: readMarks(r.strokes), revision: r.revision as number }));
    },

    async save({ id, marks, revision }) {
      const [side, page] = id.split(":");
      const { data, error } = await createClient().rpc("annotations_save", { p_key: key, p_document: side, p_page: Number(page), p_strokes: marks, p_revision: revision });
      if (!error) return data.saved ? { ok: true, revision: data.revision } : { ok: false, why: "newer", marks: readMarks(data.strokes), revision: data.revision };
      if (error.code === "42501" || error.code === "PGRST301" || error.code === "PGRST303") return refused("your session ran out. sign in again and your drawings are saved.", true);
      if (error.code === "53400") return refused(FULL[error.hint ?? ""] ?? FULL.site!);
      if (error.code === "22023") return refused("couldn't save this drawing. refresh the page and try again.");
      return { ok: false, why: "offline" };
    },

    readDrafts() {
      try {
        const saved: unknown = JSON.parse((place && localStorage.getItem(place)) || "[]");
        return Array.isArray(saved) ? (saved as SavedPage[]).filter((d) => /^(qp|ms):\d+$/.test(d?.id) && Number.isInteger(d.revision)).map((d) => ({ id: d.id, revision: d.revision, marks: readMarks(d.marks) })) : [];
      } catch {
        return [];
      }
    },

    writeDrafts(pages) {
      if (!place) return;
      try {
        if (pages.length) localStorage.setItem(place, JSON.stringify(pages));
        else localStorage.removeItem(place);
      } catch {} // full or blocked: it stays on screen and is tried again
    },
  };
}
