import type { ReactNode } from "react";

export function AuthHeading({
  eyebrow,
  title,
  sticker,
  children,
}: {
  eyebrow: string;
  title: string;
  sticker?: string;
  children?: ReactNode;
}) {
  return (
    <div className="relative mb-6">
      {sticker ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/stickers/${sticker}.png`}
          alt=""
          aria-hidden="true"
          width={84}
          height={84}
          className="sticker absolute -right-2 -top-6 h-[72px] w-[72px] rotate-12 sm:-right-10 sm:h-[84px] sm:w-[84px]"
        />
      ) : null}
      <p className="label text-c6">{eyebrow}</p>
      <h1 className="mega mt-3 pr-16 text-[48px] leading-[0.85] sm:pr-0 sm:text-[68px]">{title}</h1>
      {children ? <p className="mt-3 text-[16px] leading-relaxed sm:mt-5 text-white/70">{children}</p> : null}
    </div>
  );
}
