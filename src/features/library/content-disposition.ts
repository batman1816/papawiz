/** A Content-Disposition value that survives any stored file name (RFC 6266, RFC 5987). */
export function contentDisposition(type: "inline" | "attachment", fileName: string): string {
  const clean = fileName
    .replace(/\p{Cs}/gu, "")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/[/\\:*?"<>|]+/g, "-")
    .trim()
    .replace(/\.pdf$/i, "")
    .replace(/^[.\s-]+/, "");
  const name = `${Array.from(clean).slice(0, 120).join("").trim() || "past-paper"}.pdf`;
  const ascii = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]|[%;]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
