"use client";

/** What a failed page shows: say so plainly, offer a reload and a way home. A reload also fixes a tab left open over an update. */
export function Broken({ digest }: { digest?: string }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-24 md:px-6" role="alert">
      <h1 className="mega text-[clamp(2.6rem,9vw,5rem)] text-white">that didn&apos;t load</h1>
      <p className="mt-5 max-w-xl text-white/75">something went wrong on our side. your saved papers are safe. try again in a moment.</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <button type="button" onClick={() => window.location.reload()} className="inline-flex h-12 items-center rounded-full bg-c6 px-6 font-bold text-black">
          try again
        </button>
        {/* a full page load on purpose: the app may be the thing that broke */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="inline-flex h-12 items-center rounded-full border border-white/20 px-6 font-semibold hover:bg-white/10">
          go to the home page
        </a>
      </div>
      {digest ? <p className="label mt-6 text-white/55">error code {digest}</p> : null}
    </div>
  );
}
