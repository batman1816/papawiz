"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import { createClient } from "@/lib/supabase/client";
import { registerUploadsAction } from "./actions";

const MAX_BYTES = 15 * 1024 * 1024;

/** PDFs from a computer, straight into our storage, three at a time. */
export function UploadPdfs({ usedMb, limitMb }: { usedMb: number; limitMb: number }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ message?: string; error?: string }>({});
  const full = usedMb >= limitMb;

  async function send(list: FileList | null) {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setResult({});
    if (files.length > 50) return setResult({ error: "50 PDFs at a time is the most. for more, use a Google Drive folder." });
    const bad = files.filter((f) => !/\.pdf$/i.test(f.name) || f.size > MAX_BYTES);
    const good = files.filter((f) => !bad.includes(f));
    const failed = bad.map((f) => `${f.name} (${/\.pdf$/i.test(f.name) ? "over 15 MB" : "not a PDF"})`);
    const saved: Array<{ path: string; name: string }> = [];
    setProgress({ done: 0, total: good.length });
    const store = createClient().storage.from("past-papers");
    const queue = [...good];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const path = `${crypto.randomUUID()}.pdf`;
          const { error } = await store.upload(path, f, { contentType: "application/pdf" }).catch(() => ({ error: { message: "network" } }));
          if (error) failed.push(`${f.name} (${/row-level|security|policy/i.test(error.message) ? "no space left here, use Drive" : "didn't upload"})`);
          else saved.push({ path, name: f.name });
          setProgress((p) => p && { ...p, done: p.done + 1 });
        }
      }),
    );
    const res = saved.length ? await registerUploadsAction(saved).catch(() => ({ error: "the upload finished but couldn't be saved. try again." })) : {};
    setProgress(null);
    setResult({
      message: "message" in res ? res.message : undefined,
      error: ["error" in res ? res.error : "", failed.length ? `not added: ${failed.join(", ")}.` : ""].filter(Boolean).join(" ") || undefined,
    });
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div>
      <input ref={input} id="pdfs" type="file" accept="application/pdf,.pdf" multiple disabled={Boolean(progress) || full} onChange={(e) => send(e.target.files)} className="peer sr-only" />
      <label htmlFor="pdfs" className={buttonClass("secondary", "md", "cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-white peer-disabled:cursor-not-allowed peer-disabled:opacity-50")}>
        {progress ? <><Spinner /> uploading {progress.done} of {progress.total}…</> : "choose PDFs"}
      </label>
      <p className="mt-3 text-sm text-white/60">{full ? "this space is full. use a Google Drive folder instead." : `${usedMb} of ${limitMb} MB used. good for a few papers; use Drive for lots.`}</p>
      {result.message ? <p role="status" className="mt-2 text-sm font-semibold text-success">{result.message}</p> : null}
      {result.error ? <p role="alert" className="mt-2 text-sm text-danger">{result.error}</p> : null}
    </div>
  );
}
