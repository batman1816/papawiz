import type { Metadata } from "next";
import { Lost } from "./_ui/Lost";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh flex-col">
      <Lost />
    </main>
  );
}
