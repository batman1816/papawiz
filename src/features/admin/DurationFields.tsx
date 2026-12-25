"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui/field";
import { DURATIONS } from "./schemas";

/** How long + label fields shared by the grant and invite forms. */
export function DurationFields({ idPrefix, defaultDuration = "30" }: { idPrefix: string; defaultDuration?: string }) {
  const [duration, setDuration] = useState(defaultDuration);
  return (
    <>
      <div className="w-48">
        <label htmlFor={`${idPrefix}-duration`} className="text-[13px] font-semibold">
          how long
        </label>
        <Select id={`${idPrefix}-duration`} name="duration" value={duration} onChange={(e) => setDuration(e.target.value)} className="mt-1.5 w-full">
          {DURATIONS.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </Select>
      </div>
      {duration === "custom" ? (
        <div className="w-32">
          <label htmlFor={`${idPrefix}-custom`} className="text-[13px] font-semibold">
            how many days
          </label>
          <Input id={`${idPrefix}-custom`} name="custom_days" type="number" min={1} max={3660} placeholder="e.g. 45" required className="mt-1.5" />
        </div>
      ) : null}
      <div className="min-w-[160px] flex-1">
        <label htmlFor={`${idPrefix}-label`} className="text-[13px] font-semibold">
          label (optional)
        </label>
        <Input id={`${idPrefix}-label`} name="label" maxLength={80} placeholder="e.g. class 10B, trial" className="mt-1.5" />
      </div>
    </>
  );
}
