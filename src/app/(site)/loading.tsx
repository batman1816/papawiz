/** Shown the instant a link is pressed, while the page is being made. */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-16 md:px-6 md:py-20" role="status">
      <span className="sr-only">loading…</span>
      <div className="animate-pulse motion-reduce:animate-none" aria-hidden="true">
        <div className="h-4 w-28 rounded-full bg-white/10" />
        <div className="mt-5 h-16 w-72 max-w-full rounded-2xl bg-white/10 md:h-24 md:w-[28rem]" />
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 rounded-3xl border border-white/10 bg-white/[0.04]" />
          ))}
        </div>
      </div>
    </div>
  );
}
