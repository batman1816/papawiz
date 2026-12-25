"use client";

import { useActionState, useRef, useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { useKeepFields } from "@/lib/use-keep-fields";
import { sendContactAction, type ContactState } from "./actions";
import { CONTACT_TOPICS, TOPIC_HINTS, TOPIC_LABELS, isTopic, type ContactTopic } from "./schemas";

function invalid(error: string | undefined, id: string) {
  return error ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {};
}

export function ContactForm({ name, email, topic, message }: { name?: string; email?: string; topic?: ContactTopic; message?: string }) {
  const [state, action] = useActionState(sendContactAction, {} as ContactState);
  const [length, setLength] = useState((state.values?.message ?? message ?? "").trim().length);
  const [chosen, setChosen] = useState<ContactTopic>(topic ?? "general");
  const form = useRef<HTMLFormElement>(null);
  useKeepFields(form);
  const fe = state.fieldErrors ?? {};
  const v = state.values;

  if (state.sent) {
    return (
      <div role="status" className="rounded-3xl bg-c2 p-7 text-black sm:p-9">
        <h2 className="font-display text-5xl font-extrabold lowercase tracking-[-0.05em]">got it ✅</h2>
        <p className="mt-3 text-lg leading-snug text-black/75">
          thanks! your message is sent. a real person will read it and reply to{" "}
          <strong className="break-all text-black">{state.sent.email || "your email"}</strong>.
        </p>
      </div>
    );
  }

  return (
    <form ref={form} action={action} className="space-y-4" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="your name" htmlFor="name" error={fe.name}>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            required
            maxLength={100}
            defaultValue={v?.name ?? name ?? ""}
            {...invalid(fe.name, "name")}
          />
        </Field>
        <Field label="email (so we can reply)" htmlFor="email" error={fe.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            defaultValue={v?.email ?? email ?? ""}
            {...invalid(fe.email, "email")}
          />
        </Field>
      </div>
      <Field label="what's it about?" htmlFor="topic" error={fe.topic}>
        <Select id="topic" name="topic" value={chosen} onChange={(e) => isTopic(e.target.value) && setChosen(e.target.value)} {...invalid(fe.topic, "topic")}>
          {CONTACT_TOPICS.map((t) => (
            <option key={t} value={t}>
              {TOPIC_LABELS[t]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="message"
        htmlFor="message"
        error={fe.message}
        hint={TOPIC_HINTS[chosen] || undefined}
        aside={
          length > 4500 ? (
            <span className={length > 5000 ? "text-[12px] text-danger tabular" : "text-[12px] text-white/45 tabular"} aria-hidden="true">
              {length.toLocaleString("en-IN")}/5,000
            </span>
          ) : null
        }
      >
        <Textarea
          id="message"
          name="message"
          required
          minLength={10}
          maxLength={5000}
          rows={7}
          defaultValue={v?.message ?? message ?? ""}
          onChange={(e) => setLength(e.currentTarget.value.trim().length)}
          {...invalid(fe.message, "message")}
        />
      </Field>
      {/* Honeypot: hidden from people and screen readers, bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">leave this empty</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <SubmitButton size="lg" className="w-full sm:w-auto" pendingLabel="sending…">
        send message
      </SubmitButton>
    </form>
  );
}
