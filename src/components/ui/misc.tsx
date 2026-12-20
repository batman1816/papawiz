import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Container({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mx-auto w-full max-w-6xl px-5 sm:px-8", className)} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-3xl border border-line bg-surface", className)} {...props} />;
}

type Tone = "neutral" | "accent" | "success" | "warn" | "danger";

const badgeTones: Record<Tone, string> = {
  neutral: "border-line-strong text-ink-2 bg-white/[0.04]",
  accent: "border-accent/25 text-accent bg-accent-soft",
  success: "border-success/25 text-success bg-success-soft",
  warn: "border-warn/25 text-warn bg-warn-soft",
  danger: "border-danger/25 text-danger bg-danger-soft",
};

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full border px-2.5 font-mono text-[10.5px] uppercase tracking-[0.08em]",
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

const noticeTones: Record<Exclude<Tone, "neutral"> | "neutral", string> = {
  neutral: "border-line bg-paper-2 text-ink-2",
  accent: "border-accent/30 bg-accent-soft text-accent-ink",
  success: "border-success/20 bg-success-soft text-success",
  warn: "border-warn/20 bg-warn-soft text-warn",
  danger: "border-danger/20 bg-danger-soft text-danger",
};

export function Notice({
  tone = "neutral",
  title,
  children,
  className,
  role,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: "alert" | "status";
}) {
  return (
    <div role={role} className={cn("rounded-2xl border px-4 py-3 text-sm leading-relaxed", noticeTones[tone], className)}>
      {title ? <p className="font-medium">{title}</p> : null}
      {children ? <div className={title ? "mt-0.5 opacity-90" : undefined}>{children}</div> : null}
    </div>
  );
}

/** "01 — Label" style section marker. */
export function SectionLabel({ index, children, className }: { index?: string; children: ReactNode; className?: string }) {
  return (
    <p className={cn("eyebrow flex items-center gap-3", className)}>
      {index ? <span className="text-accent">{index}</span> : null}
      {index ? <span aria-hidden className="h-px w-6 bg-line-strong" /> : null}
      <span>{children}</span>
    </p>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-6 border-b border-line pb-8 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="max-w-2xl">
        {eyebrow ? <p className="eyebrow mb-3">{eyebrow}</p> : null}
        <h1 className="text-[44px] lowercase leading-[0.95] sm:text-[60px]">{title}</h1>
        {description ? <p className="mt-3 text-[15px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center">
      <p className="font-display text-2xl font-extrabold lowercase tracking-[-0.04em] text-ink">{title}</p>
      {children ? <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div> : null}
      {action ? <div className="mt-6 flex justify-center">{action}</div> : null}
    </div>
  );
}
