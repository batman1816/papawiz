"use client";

import { useActionState } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/action-state";
import { updateProfileAction } from "./actions";
import type { CountryOption } from "./countries";

function invalid(error: string | undefined, id: string) {
  return error ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {};
}

export function ProfileForm({
  email,
  profile,
  countries,
}: {
  email: string | null;
  profile: { display_name: string | null; institution: string | null; country_code: string | null } | null;
  countries: { top: CountryOption[]; rest: CountryOption[] };
}) {
  const [state, action] = useActionState(updateProfileAction, {} as ActionState);
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert">
          {state.error}
        </Notice>
      ) : null}
      <Field label="email" htmlFor="account-email" hint="this is how you sign in. to change it, message us.">
        <Input id="account-email" value={email ?? ""} readOnly aria-readonly className="text-white/60" />
      </Field>
      <Field label="your name" htmlFor="display_name" error={fe.display_name}>
        <Input
          id="display_name"
          name="display_name"
          autoComplete="name"
          maxLength={60}
          defaultValue={v?.display_name ?? profile?.display_name ?? ""}
          {...invalid(fe.display_name, "display_name")}
        />
      </Field>
      <Field
        label="school or coaching centre"
        htmlFor="institution"
        error={fe.institution}
        hint="printed at the top of your papers when you're on premium."
      >
        <Input
          id="institution"
          name="institution"
          autoComplete="organization"
          maxLength={100}
          placeholder="e.g. Dhaka Grammar School"
          defaultValue={v?.institution ?? profile?.institution ?? ""}
          {...invalid(fe.institution, "institution")}
        />
      </Field>
      <Field label="country" htmlFor="country_code" error={fe.country_code}>
        <Select
          id="country_code"
          name="country_code"
          defaultValue={v?.country_code ?? profile?.country_code ?? ""}
          {...invalid(fe.country_code, "country_code")}
        >
          <option value="">not set</option>
          <optgroup label="common">
            {countries.top.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="all countries">
            {countries.rest.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </optgroup>
        </Select>
      </Field>
      <div className="flex flex-wrap items-center gap-4 pt-1">
        <SubmitButton pendingLabel="saving…">save changes</SubmitButton>
        {state.message ? (
          <p role="status" className="text-sm font-semibold text-success">
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
