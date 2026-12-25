"use client";

import { Broken } from "../_ui/Broken";

export default function SiteError({ error }: { error: Error & { digest?: string } }) {
  return <Broken digest={error.digest} />;
}
