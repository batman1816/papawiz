"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import type { Crumb } from "./paper";

const GAP = 18; // the "›" and its spaces

/** Where you are. When space is short, crumbs go from the front, whole ones only. */
export function Crumbs({ items }: { items: Crumb[] }) {
  const box = useRef<HTMLElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [skip, setSkip] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const widths = [...(ruler.current?.children ?? [])].map((c) => c.getBoundingClientRect().width);
      let room = el.clientWidth;
      let first = widths.length;
      while (first > 0 && room >= widths[first - 1]!) room -= widths[--first]! + GAP;
      // "…" needs its place too
      if (first > 0 && room < 0) first += 1;
      setSkip(Math.min(first, widths.length));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [items]);

  const shown = items.slice(skip);
  return (
    <nav ref={box} aria-label="Breadcrumb" className="relative h-5 overflow-hidden text-xs leading-5 text-white/60">
      <span ref={ruler} aria-hidden="true" className="invisible absolute left-0 top-0 flex whitespace-nowrap">
        {items.map((c) => <span key={c.href}>{c.text}</span>)}
      </span>
      <ol className="flex whitespace-nowrap">
        {skip > 0 && shown.length > 0 ? <li aria-hidden="true">… ›&nbsp;</li> : null}
        {shown.map((c, i) => (
          <li key={c.href}>
            <Link href={c.href} className="hover:text-white hover:underline focus-visible:outline-offset-[-1px]">{c.text}</Link>
            {i < shown.length - 1 ? <span aria-hidden="true" className="px-1.5">›</span> : null}
          </li>
        ))}
      </ol>
    </nav>
  );
}
