"use client";

import { Button } from "@/components/ui/button";

/** A page or button that failed. After a new version goes live, an old tab's buttons stop working: a reload fixes it. */
export default function SiteError({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-24 md:px-6" role="alert">
      <h1 className="mega text-[clamp(2.6rem,9vw,5rem)] text-white">that didn&apos;t work</h1>
      <p className="mt-5 max-w-xl text-white/70">
        papawiz may have been updated while this page was open. reload and try again: saved papers are safe.
      </p>
      <Button className="mt-7" size="lg" onClick={() => window.location.reload()}>
        reload the page
      </Button>
      {error.digest ? <p className="label mt-6 text-white/40">code {error.digest}</p> : null}
    </div>
  );
}
