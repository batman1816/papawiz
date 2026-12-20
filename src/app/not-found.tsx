import Link from "next/link";

export default function NotFound() {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/stickers/ghost.png" alt="" aria-hidden="true" width={120} height={120} className="sticker mb-6 h-28 w-28 -rotate-12" />
      <p className="label text-c6">error 404</p>
      <h1 className="mega chrome mt-4 text-[clamp(4rem,16vw,12rem)]">lost?</h1>
      <p className="mt-6 max-w-md text-lg text-white/70">this page doesn&apos;t exist (or it ghosted us). let&apos;s get you back.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/" className="rounded-full bg-c6 px-6 py-3 font-bold text-black transition-transform hover:-translate-y-0.5">
          home
        </Link>
        <Link href="/generate" className="label rounded-full border border-white/15 px-5 py-3.5 text-white/75 hover:bg-white/5">
          build a paper
        </Link>
      </div>
    </main>
  );
}
