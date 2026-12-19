import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PapaWiz",
  description: "Build real exam papers from real past-paper questions. Free, unlimited.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
