"use client";

import { useActionState, useState } from "react";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/action-state";
import type { PaymentMethod, PaymentSettings, Prices } from "@/lib/public-data";
import { saveNoticeAction, savePaymentAction, savePricesAction } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p role="status" className="text-sm font-semibold text-success">
        {state.message}
      </p>
    );
  return null;
}

function Box({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
      <p className="label text-white/45">{label}</p>
      <h2 className="mt-1 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">{title}</h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function PricesForm({ prices }: { prices: Prices }) {
  const [state, action] = useActionState(savePricesAction, {} as ActionState);
  return (
    <Box title="prices" label="what premium costs">
      <form action={action} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="monthly (৳)" htmlFor="monthly">
            <Input id="monthly" name="monthly" type="number" min={1} step={1} required defaultValue={prices.premium.monthly} />
          </Field>
          <Field label="yearly (৳)" htmlFor="yearly">
            <Input id="yearly" name="yearly" type="number" min={1} step={1} required defaultValue={prices.premium.yearly} />
          </Field>
          <Field label="currency" htmlFor="currency" hint="3 letters">
            <Input id="currency" name="currency" maxLength={3} required defaultValue={prices.currency || "BDT"} className="uppercase" />
          </Field>
        </div>
        <label className="flex min-h-10 items-center gap-2.5 text-sm text-white/80">
          <input type="checkbox" name="confirmed_by_owner" defaultChecked={Boolean(prices.confirmed_by_owner)} className="size-5 accent-[#ff5cc8]" />
          the owner has confirmed these prices
        </label>
        <div className="flex flex-wrap items-center gap-4">
          <SubmitButton pendingLabel="saving…">save prices</SubmitButton>
          <Status state={state} />
        </div>
      </form>
    </Box>
  );
}

type Row = PaymentMethod & { key: number };

export function PaymentForm({ payment }: { payment: PaymentSettings }) {
  const [state, action] = useActionState(savePaymentAction, {} as ActionState);
  const [rows, setRows] = useState<Row[]>(() => payment.methods.map((m, i) => ({ ...m, key: i })));
  const [nextKey, setNextKey] = useState(payment.methods.length);
  return (
    <Box title="payment methods" label="where people send the money">
      <form action={action} className="space-y-4">
        <p className="text-sm text-white/60">
          type your account number to switch a method on. while every account is empty, people are asked to message you
          instead. don&apos;t change the short name of a method people have already used.
        </p>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.key} className="rounded-2xl border border-white/10 p-4">
              <fieldset className="grid gap-3 sm:grid-cols-[110px_1fr_1.3fr_1fr_auto] sm:items-end">
                <legend className="label mb-2 text-white/45">method {i + 1}</legend>
                <Field label="short name" htmlFor={`mid-${r.key}`}>
                  <Input id={`mid-${r.key}`} name="method_id" defaultValue={r.id} placeholder="bkash" className="font-mono" />
                </Field>
                <Field label="name" htmlFor={`mname-${r.key}`}>
                  <Input id={`mname-${r.key}`} name="method_name" defaultValue={r.name} placeholder="bKash" />
                </Field>
                <Field label="account / number" htmlFor={`macc-${r.key}`}>
                  <Input id={`macc-${r.key}`} name="method_account" defaultValue={r.account} placeholder="01XXXXXXXXX" />
                </Field>
                <Field label="type" htmlFor={`mkind-${r.key}`}>
                  <Input id={`mkind-${r.key}`} name="method_kind" defaultValue={r.kind} placeholder="Send Money" />
                </Field>
                <Button variant="ghost" size="md" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`remove method ${i + 1}`}>
                  remove
                </Button>
              </fieldset>
            </li>
          ))}
        </ul>
        {rows.length < 8 ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setRows((rs) => [...rs, { id: "", name: "", account: "", kind: "", key: nextKey }]);
              setNextKey((k) => k + 1);
            }}
          >
            + add method
          </Button>
        ) : null}
        <Field label="instructions (shown under the account number)" htmlFor="instructions" hint="1000 characters max.">
          <Textarea id="instructions" name="instructions" maxLength={1000} rows={3} defaultValue={payment.instructions} />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <SubmitButton pendingLabel="saving…">save payment methods</SubmitButton>
          <Status state={state} />
        </div>
      </form>
    </Box>
  );
}

export function NoticeForm({ text }: { text: string | null }) {
  const [state, action] = useActionState(saveNoticeAction, {} as ActionState);
  return (
    <Box title="site notice" label="a line at the top of every page">
      <form action={action} className="space-y-4">
        <Field label="banner text" htmlFor="notice-text" hint="one line, 300 characters max. leave empty to hide the banner.">
          <Input id="notice-text" name="text" maxLength={300} defaultValue={text ?? ""} placeholder="e.g. new physics papers are up" />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <SubmitButton pendingLabel="saving…">save notice</SubmitButton>
          <Status state={state} />
        </div>
      </form>
    </Box>
  );
}
