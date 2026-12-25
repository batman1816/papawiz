"use client";

import { useState } from "react";
import type { Prices } from "@/lib/public-data";
import { cn } from "@/lib/cn";
import { PlanCards } from "./Plans";
import { yearlySavingPercent, type BillingPeriod } from "./money";

/** The plan cards with a monthly / yearly switch on top. */
export function PricingPlans(props: {
  prices: Prices;
  freeHref: string;
  freeLabel: string;
  payText: string | null;
  currentPlan?: "free" | "premium" | null;
}) {
  const [period, setPeriod] = useState<BillingPeriod>("monthly");
  const saving = yearlySavingPercent(props.prices);
  return (
    <div>
      <div className="mb-6 flex justify-center">
        <div role="group" aria-label="pay by month or year" className="inline-flex rounded-full border border-white/15 bg-white/[0.04] p-1">
          {(["monthly", "yearly"] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                "flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-colors",
                period === p ? "bg-white text-black" : "text-white/70 hover:text-white",
              )}
            >
              {p}
              {p === "yearly" && saving > 0 ? (
                <span className={cn("label rounded-full px-2 py-0.5 text-[10px]", period === p ? "bg-c2 text-black" : "bg-c2/15 text-c2")}>
                  save {saving}%
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      <PlanCards {...props} period={period} />
    </div>
  );
}
