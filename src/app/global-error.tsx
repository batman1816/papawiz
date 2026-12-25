"use client";

import { Broken } from "./_ui/Broken";
import "./globals.css";

/** Only when the root layout itself failed, so it brings its own document. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body className="text-ink">
        <title>Something went wrong · papawiz</title>
        <main className="flex min-h-dvh flex-col justify-center">
          <Broken digest={error.digest} />
        </main>
      </body>
    </html>
  );
}
