import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter_Tight, JetBrains_Mono } from "next/font/google";
import "./globals.css";

// Variable fonts: one file per family covers every weight the page (and future edits) use.
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});
const body = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});
const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const SITE_URL = "https://papawiz.vercel.app";
const TITLE = "PapaWiz: exam papers, made in seconds";
const DESCRIPTION =
  "Build real exam papers from real past-paper questions. Pick your syllabus, topics, marks and difficulty. Free and unlimited for students and teachers.";
const SHARE_DESCRIPTION = "Exam papers from real past-paper questions. Pick a syllabus, topics, marks and difficulty. Free, unlimited, no cap.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "PapaWiz",
  keywords: ["past papers", "exam paper builder", "exam practice", "revision", "past paper questions", "teachers", "students"],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "PapaWiz",
    title: "PapaWiz: paper wizardry",
    description: SHARE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "PapaWiz: paper wizardry",
    description: SHARE_DESCRIPTION,
  },
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
