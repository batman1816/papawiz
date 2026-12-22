"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";
import { createClient } from "@/lib/supabase/client";
import { ImageError, prepareImage, type AssetKind } from "./image-prep";

/** Picks a picture, shrinks it in the browser (webp becomes png) and uploads it to your private folder. */
export function AssetPicker({
  kind,
  userId,
  locked,
  previewUrl,
  hasValue,
  onUploaded,
  onRemove,
}: {
  kind: AssetKind;
  userId: string;
  locked: boolean;
  previewUrl: string | null;
  hasValue: boolean;
  onUploaded: (path: string, objectUrl: string) => void;
  onRemove: () => void;
}) {
  const inputId = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = kind === "logo" ? "logo" : "watermark picture";

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const img = await prepareImage(file, kind);
      const path = `${userId}/${kind}-${crypto.randomUUID().slice(0, 8)}.${img.ext}`;
      const { error: upErr } = await createClient().storage.from("user-assets").upload(path, img.blob, { contentType: img.mime, upsert: false });
      if (upErr) {
        const m = `${upErr.message}`.toLowerCase();
        throw new ImageError(
          m.includes("row-level") || m.includes("policy") || m.includes("unauthorized") || m.includes("403")
            ? "uploading your own pictures is a premium thing."
            : m.includes("size") || m.includes("too large")
              ? "that picture is still over 2 MB. try a simpler one."
              : "couldn't upload that just now. try again in a minute.",
        );
      }
      onUploaded(path, URL.createObjectURL(img.blob));
    } catch (e) {
      setError(e instanceof ImageError ? e.message : "couldn't use that picture. try another one.");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-line-strong bg-white/[0.04]">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt={`your ${word}`} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="px-1 text-center text-[11px] text-faint">{hasValue ? "saved" : "none yet"}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input id={inputId} ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={locked || busy} onChange={(e) => void pick(e.target.files?.[0])} />
          <label
            htmlFor={inputId}
            className={`inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-full border border-line-strong bg-white/[0.04] px-4 text-[13px] font-semibold text-ink transition-colors hover:bg-white/10 focus-within:ring-4 focus-within:ring-accent/30 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-accent/30 ${locked || busy ? "pointer-events-none opacity-45" : ""}`}
          >
            {busy ? <Spinner /> : null}
            {busy ? "uploading" : hasValue ? `swap ${word}` : `upload ${word}`}
          </label>
          {hasValue ? (
            <Button size="sm" variant="ghost" onClick={onRemove} disabled={locked || busy}>
              remove
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-[12.5px] text-muted">png, jpg or webp. we shrink it for you and keep it private to your account.</p>
      {error ? (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
