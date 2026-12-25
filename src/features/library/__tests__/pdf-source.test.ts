import { describe, expect, it, vi } from "vitest";
import { contentDisposition } from "../content-disposition";
import { openDrivePdf, openStoredPdf, type PdfSource } from "../pdf-source";

const ID = "1AbcDEFghij_-klmn";
const pdf = "%PDF-1.7\nhello";
const fake = (...answers: Array<() => Response>) => {
  let n = 0;
  return vi.fn(async () => answers[Math.min(n++, answers.length - 1)]!()) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
};
const ok = (body: BodyInit = pdf, headers: Record<string, string> = { "content-type": "application/octet-stream" }) => () => new Response(body, { headers });
const to = (location: string) => () => new Response(null, { status: 303, headers: { location } });
const text = async (s: PdfSource) => (s.ok ? new Response(s.body).text() : s.reason);
const chunks = (...parts: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(new TextEncoder().encode(p));
      c.close();
    },
  });

describe("openDrivePdf", () => {
  it("streams a PDF from the download address", async () => {
    const fetcher = fake(ok());
    const r = await openDrivePdf(ID, { fetcher });
    expect(r.ok).toBe(true);
    expect(await text(r)).toBe(pdf);
    expect(fetcher.mock.calls[0]![0]).toBe(`https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t`);
  });

  it("finds the PDF mark across small chunks", async () => {
    expect(await text(await openDrivePdf(ID, { fetcher: fake(ok(chunks("%P", "D", "F-1.7", " rest"))) }))).toBe("%PDF-1.7 rest");
  });

  it("never passes on Google's HTML, whatever it is labelled", async () => {
    for (const answer of [ok("<html>quota</html>", { "content-type": "text/html; charset=utf-8" }), ok("<html>quota</html>"), ok("")]) {
      const r = await openDrivePdf(ID, { fetcher: fake(answer) });
      expect(r).toMatchObject({ ok: false, status: 502 });
      expect(await text(r)).not.toContain("<");
    }
  });

  it("maps upstream errors", async () => {
    expect(await openDrivePdf(ID, { fetcher: fake(() => new Response("", { status: 404 })) })).toMatchObject({ ok: false, status: 404 });
    expect(await openDrivePdf(ID, { fetcher: fake(() => new Response("", { status: 403 })) })).toMatchObject({ ok: false, status: 502 });
    const down = vi.fn(async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
    expect(await openDrivePdf(ID, { fetcher: down })).toMatchObject({ ok: false, status: 502 });
  });

  it("follows redirects to Google hosts only", async () => {
    const good = fake(to("https://doc-0c-docs.googleusercontent.com/x"), ok());
    expect(await openDrivePdf(ID, { fetcher: good })).toMatchObject({ ok: true });
    for (const bad of ["https://evil.example/x.pdf", "http://drive.google.com/x", "https://accounts.google.com/login", "https://googleusercontent.com.evil.example/x"]) {
      const fetcher = fake(to(bad), ok());
      expect(await openDrivePdf(ID, { fetcher })).toMatchObject({ ok: false, status: 502 });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
    expect(await openDrivePdf(ID, { fetcher: fake(to("https://drive.google.com/loop")) })).toMatchObject({ ok: false });
  });

  it("refuses files over the limit, declared or not", async () => {
    expect(await openDrivePdf(ID, { fetcher: fake(ok(pdf, { "content-length": "999" })), maxBytes: 100 })).toMatchObject({ ok: false, status: 502 });
    const r = await openDrivePdf(ID, { fetcher: fake(ok(chunks("%PDF-1.7", "x".repeat(200)))), maxBytes: 100 });
    expect(r.ok).toBe(true);
    await expect(text(r)).rejects.toThrow("size limit");
  });

  it("gives up when nothing answers", async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    expect(await openDrivePdf(ID, { fetcher: hang, timeoutMs: 10 })).toMatchObject({ ok: false, status: 502 });
  });

  it("puts only a Drive id into an address", async () => {
    for (const bad of ["", "short", "1AbcDEFghij&x=1", "../../etc/passwd", "1AbcDEFghij#frag"]) {
      const fetcher = fake(ok());
      expect(await openDrivePdf(bad, { fetcher })).toMatchObject({ ok: false, status: 404 });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });
});

describe("openStoredPdf", () => {
  const signed = "https://abc.supabase.co/storage/v1/object/sign/past-papers/a.pdf?token=t";
  it("reads from storage and stays on its host", async () => {
    expect(await text(await openStoredPdf(signed, { fetcher: fake(ok()) }))).toBe(pdf);
    expect(await openStoredPdf(signed, { fetcher: fake(to("https://evil.example/a.pdf"), ok()) })).toMatchObject({ ok: false });
  });
});

describe("contentDisposition", () => {
  it("keeps odd names from breaking the header", () => {
    expect(contentDisposition("attachment", "0625_s23_qp_42.pdf")).toBe(`attachment; filename="0625_s23_qp_42.pdf"; filename*=UTF-8''0625_s23_qp_42.pdf`);
    const odd = contentDisposition("inline", 'Physique "é" (2023)\r\n/..\\\u202eঅ;%.pdf');
    expect(odd).toMatch(/^inline; filename="[\x20-\x7e]+\.pdf"; filename\*=UTF-8''[A-Za-z0-9%._~!-]+\.pdf$/);
    expect(odd).not.toMatch(/filename="[^"]*[\\/]/);
    expect(contentDisposition("inline", "\ud800..")).toContain('filename="past-paper.pdf"');
  });
});
