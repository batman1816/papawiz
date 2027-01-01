import { PICTURE_PATH } from "@/features/pictures/address";
import { readPicture } from "@/features/pictures/read";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const plain = (status: number, message: string) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", "X-Content-Type-Options": "nosniff" } });

/**
 * The picture of a question or of its mark scheme, a small PDF. Public like the questions themselves, and it never
 * changes under the same address, so browsers and the CDN keep it for a year. src/proxy.ts skips this route: no cookie
 * may get onto a shared copy.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path.join("/");
  if (!PICTURE_PATH.test(path)) return plain(404, "picture not found");
  const bytes = await readPicture(path);
  if (!bytes) return plain(404, "picture not found");
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Vercel-CDN-Cache-Control": "public, max-age=31536000",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
