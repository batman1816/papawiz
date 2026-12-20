import type { ReactNode } from "react";

/** Header for an admin page: mono label, big lowercase title, one line of context. */
export function AdminHeader({ section, title, children, actions }: { section: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-5 border-b border-white/10 pb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="label text-white/45">admin · {section}</p>
        <h1 className="mega chrome mt-3 w-fit pb-[0.1em] pr-[0.05em] text-[clamp(3rem,8vw,5.5rem)]">{title}</h1>
        {children ? <div className="mt-3 max-w-2xl text-white/65">{children}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** "Admins only" panel for staff without the admin role. */
export function AdminOnly({ what }: { what: string }) {
  return (
    <div className="mt-8 rounded-3xl border border-dashed border-white/20 px-6 py-12 text-center">
      <p className="text-4xl" aria-hidden="true">
        🔒
      </p>
      <p className="mt-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">admins only</p>
      <p className="mx-auto mt-2 max-w-md text-white/60">
        {what} is for admins. your roles can see the rest of the admin area.
      </p>
    </div>
  );
}
