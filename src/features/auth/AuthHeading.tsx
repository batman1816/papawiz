import type { ReactNode } from "react";

export function AuthHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-3 text-[34px] leading-[1.1]">{title}</h1>
      {children ? <p className="mt-3 text-[15px] leading-relaxed text-muted">{children}</p> : null}
    </div>
  );
}
