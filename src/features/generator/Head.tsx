import type { ReactNode } from "react";

/** Gen Z page header: mono label, huge lowercase title, one sticker. */
export function Head({
  label,
  color = "var(--color-c6)",
  title,
  sticker,
  children,
  actions,
  small,
  tight,
}: {
  label: ReactNode;
  color?: string;
  title: ReactNode;
  sticker?: string;
  children?: ReactNode;
  actions?: ReactNode;
  small?: boolean;
  /** Less space around the title, for pages where the tool itself should be on the first screen. */
  tight?: boolean;
}) {
  return (
    <header className={tight ? "relative pb-5 pt-7 md:pb-7 md:pt-9" : "relative pb-8 pt-10 md:pb-12 md:pt-16"}>
      {sticker ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/stickers/${sticker}.png`}
          alt=""
          aria-hidden="true"
          width={96}
          height={96}
          className={`sticker pointer-events-none absolute right-0 rotate-12 md:right-6 ${tight ? "top-6 h-14 w-14 md:h-20 md:w-20" : "top-4 h-16 w-16 md:top-8 md:h-24 md:w-24"}`}
        />
      ) : null}
      <p className="label" style={{ color }}>
        {label}
      </p>
      <h1 className={`mega ${tight ? "mt-3" : "mt-4"} break-words pr-16 text-white md:pr-28 ${small ? "max-w-[22ch] text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.9]" : "max-w-[14ch] text-[clamp(3rem,10vw,7.5rem)]"}`}>{title}</h1>
      {children ? <div className={`max-w-2xl text-[17px] leading-relaxed text-white/70 ${tight ? "mt-3" : "mt-6"}`}>{children}</div> : null}
      {actions ? <div className="mt-7 flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}
