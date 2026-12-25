import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { SITE } from "@/lib/site";
import { Suspense } from "react";
import { connection } from "next/server";
import { NavProgress } from "@/components/site/NavProgress";
import "./globals.css";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["500", "600", "800"],
  variable: "--font-bricolage",
  display: "swap",
});
const body = Inter_Tight({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter-tight",
  display: "swap",
});
const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-jetbrains",
  display: "swap",
});

// Next fills each page's Open Graph and Twitter title and description from its own, and "./" makes each page its
// own canonical address. The picture is src/app/opengraph-image.tsx.
export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: "papawiz: past papers and exam paper maker", template: "%s · papawiz" },
  description: SITE.description,
  applicationName: "papawiz",
  alternates: { canonical: "./" },
  openGraph: { type: "website", url: "./", siteName: "papawiz", locale: "en_GB" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#000000" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page is made per request: the script nonce in src/proxy.ts only reaches pages rendered that way.
  await connection();
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body className="flex min-h-dvh flex-col text-ink">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
