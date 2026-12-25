"use client";

import { Broken } from "./_ui/Broken";

export default function RootError({ error }: { error: Error & { digest?: string } }) {
  return (
    <main id="main" className="flex min-h-dvh flex-col justify-center">
      <Broken digest={error.digest} />
    </main>
  );
}
