import Link from "next/link";

/** The inside of the "page not found" screen, with and without the site header around it. */
export function Lost() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-20 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/stickers/ghost.png" alt="" width={112} height={112} className="sticker mb-6 h-28 w-28 -rotate-12" />
      <p className="label text-c6">error 404</p>
      <h1 className="mega chrome mt-4 text-[clamp(4rem,16vw,12rem)]">lost?</h1>
      <p className="mt-6 max-w-md text-lg text-white/70">this page doesn&apos;t exist (or it ghosted us). the link may be old or mistyped. let&apos;s get you back.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="inline-flex h-12 items-center rounded-full bg-c6 px-6 font-bold text-black">
          go to the home page
        </Link>
        <Link href="/past-papers" className="inline-flex h-12 items-center rounded-full border border-white/20 px-6 font-semibold hover:bg-white/10">
          find past papers
        </Link>
      </div>
    </div>
  );
}
