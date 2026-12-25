import type { Metadata } from "next";
import { Lost } from "../_ui/Lost";

export const metadata: Metadata = { title: "Page not found" };

/** A page inside the site that doesn't exist: the menu and footer stay. */
export default function SiteNotFound() {
  return <Lost />;
}
