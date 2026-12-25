"use client";

import { useEffect, useRef } from "react";
import { MAX_PAGES, checkFile, shrinkImage, type Rotation } from "./images";
import { Spinner } from "@/components/ui/submit-button";
import { cn } from "@/lib/cn";

export type UploadState = "waiting" | "uploading" | "done" | "error";

export type PageItem = {
  uid: string;
  file: File;
  rotation: Rotation;
  /** The shrunk JPEG that gets uploaded. Null while it is being made. */
  blob: Blob | null;
  url: string | null;
  /** Problem with the photo itself (not an image, could not be shrunk). */
  problem: string | null;
  upload: UploadState;
  uploadError: string | null;
};

let counter = 0;
const newUid = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;
const kb = (n: number) => `${Math.max(Math.round(n / 1024), 1)} KB`;

/** Pick, shrink, reorder, rotate and remove the pages. Controlled: the parent owns the list. */
export function PagePicker({ pages, setPages, locked }: { pages: PageItem[]; setPages: (f: (prev: PageItem[]) => PageItem[]) => void; locked: boolean }) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const set = urls.current;
    return () => {
      for (const u of set) URL.revokeObjectURL(u);
    };
  }, []);

  function patch(uid: string, p: Partial<PageItem>) {
    setPages((prev) => prev.map((x) => (x.uid === uid ? { ...x, ...p } : x)));
  }

  async function process(uid: string, file: File, rotation: Rotation) {
    try {
      const blob = await shrinkImage(file, rotation);
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      setPages((prev) => {
        const old = prev.find((x) => x.uid === uid)?.url;
        if (old) {
          URL.revokeObjectURL(old);
          urls.current.delete(old);
        }
        return prev.map((x) => (x.uid === uid ? { ...x, blob, url, problem: null, upload: "waiting", uploadError: null } : x));
      });
    } catch (e) {
      patch(uid, { blob: null, problem: e instanceof Error ? e.message : "couldn't use that photo" });
    }
  }

  function add(list: FileList | null) {
    if (!list || locked) return;
    const room = MAX_PAGES - pages.length;
    const incoming = [...list].slice(0, Math.max(room, 0));
    const added: PageItem[] = incoming.map((file) => ({
      uid: newUid(),
      file,
      rotation: 0,
      blob: null,
      url: null,
      problem: checkFile(file),
      upload: "waiting",
      uploadError: null,
    }));
    setPages((prev) => [...prev, ...added]);
    for (const p of added) if (!p.problem) void process(p.uid, p.file, 0);
  }

  function move(index: number, by: -1 | 1) {
    setPages((prev) => {
      const j = index + by;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[j]] = [next[j]!, next[index]!];
      return next;
    });
  }

  function remove(uid: string) {
    setPages((prev) => {
      const gone = prev.find((x) => x.uid === uid);
      if (gone?.url) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return prev.filter((x) => x.uid !== uid);
    });
  }

  function rotate(p: PageItem) {
    const rotation = ((p.rotation + 90) % 360) as Rotation;
    patch(p.uid, { rotation, blob: null, problem: null });
    void process(p.uid, p.file, rotation);
  }

  const full = pages.length >= MAX_PAGES;
  const btn = "grid size-10 place-items-center rounded-full border border-white/15 text-sm font-semibold text-white/80 transition-colors hover:border-white/40 hover:text-white disabled:pointer-events-none disabled:opacity-35";

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <input ref={camera} id="check-camera" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} tabIndex={-1} aria-hidden="true" />
        <input ref={files} id="check-files" type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} tabIndex={-1} aria-hidden="true" />
        <button type="button" disabled={locked || full} onClick={() => camera.current?.click()} className={cn("inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40", pages.length === 0 ? "bg-[var(--color-c6)] text-black hover:bg-[var(--color-accent-ink)]" : "border border-white/20 text-white hover:bg-white/10")}>
          <span aria-hidden="true">📷</span> take a photo
        </button>
        <button type="button" disabled={locked || full} onClick={() => files.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-full border border-white/20 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40">
          <span aria-hidden="true">🖼️</span> choose photos
        </button>
        <p className="self-center text-[13px] text-white/50" aria-live="polite">
          {pages.length} of {MAX_PAGES} pages{full ? " (that's the most)" : ""}
        </p>
      </div>

      {pages.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/20 px-5 py-8 text-center text-sm text-white/60">add every page of the solved paper, in order. flat, well lit, no shadows, the whole page in frame.</p>
      ) : (
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="your pages, in order">
          {pages.map((p, i) => (
            <li key={p.uid} className={cn("flex gap-3 rounded-2xl border bg-[#0d0d0d] p-3", p.problem || p.uploadError ? "border-[var(--color-c3)]/60" : p.upload === "done" ? "border-[var(--color-c2)]/50" : "border-white/10")}>
              <div className="relative flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/5">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={`page ${i + 1}`} className="h-full w-full object-cover" />
                ) : p.problem ? (
                  <span aria-hidden="true">⚠️</span>
                ) : (
                  <Spinner className="size-5" />
                )}
                <span className="absolute left-1 top-1 rounded-full bg-black/80 px-1.5 text-[11px] font-bold">{i + 1}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                <div className="min-w-0 text-xs">
                  <p className="truncate font-medium text-white/80">{p.file.name}</p>
                  {p.blob ? <p className="text-white/45">{kb(p.blob.size)} after shrinking</p> : p.problem ? null : <p className="text-white/45" role="status">shrinking…</p>}
                  {p.problem ? (
                    <p role="alert" className="text-[#ffb3b3]">
                      {p.problem}
                    </p>
                  ) : null}
                  {p.upload === "uploading" ? (
                    <p className="flex items-center gap-1.5 text-white/60" role="status">
                      <Spinner className="size-3" /> uploading…
                    </p>
                  ) : null}
                  {p.upload === "done" ? <p className="text-[var(--color-c2)]">uploaded ✓</p> : null}
                  {p.uploadError ? (
                    <p role="alert" className="text-[#ffb3b3]">
                      {p.uploadError}
                    </p>
                  ) : null}
                </div>
                {locked ? null : (
                  <div className="flex flex-wrap gap-1.5">
                    {pages.length > 1 ? (
                      <>
                        <button type="button" className={btn} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`move page ${i + 1} earlier`}>
                          ↑
                        </button>
                        <button type="button" className={btn} disabled={i === pages.length - 1} onClick={() => move(i, 1)} aria-label={`move page ${i + 1} later`}>
                          ↓
                        </button>
                      </>
                    ) : null}
                    <button type="button" className={btn} disabled={Boolean(p.problem && !p.blob && checkFile(p.file))} onClick={() => rotate(p)} aria-label={`turn page ${i + 1} a quarter`}>
                      ⟳
                    </button>
                    <button type="button" className={btn} onClick={() => remove(p.uid)} aria-label={`remove page ${i + 1}`}>
                      ✕
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
