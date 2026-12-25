"use client";

import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/field";

/** A password box with a show / hide button, so people can check what they typed on a phone. */
export function PasswordInput(props: Omit<ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className="pr-16" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-controls={props.id}
        aria-label={shown ? "hide password" : "show password"}
        className="absolute inset-y-0 right-1 my-1 min-w-14 rounded-lg text-[13px] font-semibold text-ink-2 hover:bg-white/10"
      >
        {shown ? "hide" : "show"}
      </button>
    </div>
  );
}
