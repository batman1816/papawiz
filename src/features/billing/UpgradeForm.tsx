"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/cn";
import type { PaymentMethod, Prices } from "@/lib/public-data";
import { useKeepFields } from "@/lib/use-keep-fields";
import { requestPremiumAction } from "./actions";
import { PERIOD_WORDS, priceFor, taka, yearlyPerMonth, yearlySavingPercent, type BillingPeriod } from "./money";

const initial: ActionState = {};

function invalid(error?: string, id?: string) {
  return error ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {};
}

export function UpgradeForm({
  prices,
  methods,
  instructions,
  defaultPeriod = "monthly",
  extending = false,
}: {
  prices: Prices;
  methods: PaymentMethod[];
  instructions: string;
  defaultPeriod?: BillingPeriod;
  extending?: boolean;
}) {
  const [state, action] = useActionState(requestPremiumAction, initial);
  const form = useRef<HTMLFormElement>(null);
  useKeepFields(form);
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  const [period, setPeriod] = useState<BillingPeriod>(v.period === "yearly" || v.period === "monthly" ? v.period : defaultPeriod);
  const [methodId, setMethodId] = useState<string>(methods.find((m) => m.id === v.method)?.id ?? methods[0]?.id ?? "");
  const method = methods.find((m) => m.id === methodId) ?? methods[0];
  const amount = priceFor(prices, period);
  const saving = yearlySavingPercent(prices);

  return (
    <form ref={form} action={action} className="space-y-5" noValidate>
      {state.error ? (
        <Notice tone="danger" role="alert" title="that didn't go through">
          {state.error}
        </Notice>
      ) : null}

      <Step n="1" title={extending ? "how much more time?" : "pick your plan"} color="text-c1">
        <fieldset>
          <legend className="sr-only">billing period</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["monthly", "yearly"] as const).map((p) => (
              <label
                key={p}
                className={cn(
                  "relative flex cursor-pointer flex-col rounded-2xl border p-5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-c1",
                  period === p ? "border-c4 bg-c4 text-black" : "border-white/15 bg-white/[0.03] hover:bg-white/[0.06]",
                )}
              >
                <input
                  type="radio"
                  name="period"
                  value={p}
                  checked={period === p}
                  onChange={() => setPeriod(p)}
                  className="sr-only"
                />
                <span className="flex items-center justify-between gap-2">
                  <span className="label">{PERIOD_WORDS[p].label}</span>
                  {p === "yearly" && saving > 0 ? (
                    <span className={cn("label rounded-full px-2 py-0.5 text-[10px]", period === p ? "bg-black text-c2" : "bg-c2/15 text-c2")}>
                      save {saving}%
                    </span>
                  ) : null}
                </span>
                <span className="mt-2 font-display text-4xl font-extrabold tracking-[-0.05em]">{taka(priceFor(prices, p))}</span>
                <span className={cn("mt-1 text-sm", period === p ? "text-black/70" : "text-white/60")}>
                  {p === "yearly" ? `1 year · about ${taka(yearlyPerMonth(prices))}/month` : "1 month of premium"}
                </span>
              </label>
            ))}
          </div>
          {fe.period ? <p className="mt-2 text-[13px] text-danger">{fe.period}</p> : null}
        </fieldset>
      </Step>

      <Step n="2" title="pick how you pay" color="text-c2">
        <fieldset aria-describedby={fe.method ? "method-error" : undefined}>
          <legend className="sr-only">payment method</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {methods.map((m) => (
              <label
                key={m.id}
                className={cn(
                  "flex cursor-pointer flex-col rounded-2xl border px-4 py-4 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-c1",
                  methodId === m.id ? "border-white bg-white text-black" : "border-white/15 bg-white/[0.03] hover:bg-white/[0.06]",
                )}
              >
                <input
                  type="radio"
                  name="method"
                  value={m.id}
                  checked={methodId === m.id}
                  onChange={() => setMethodId(m.id)}
                  className="sr-only"
                />
                <span className="text-lg font-bold">{m.name}</span>
                {m.kind ? <span className={cn("text-sm", methodId === m.id ? "text-black/60" : "text-white/55")}>{m.kind}</span> : null}
              </label>
            ))}
          </div>
          {fe.method ? (
            <p id="method-error" className="mt-2 text-[13px] text-danger">
              {fe.method}
            </p>
          ) : null}
        </fieldset>
      </Step>

      {method ? (
        <Step n="3" title="send the money" color="text-c5">
          <div className="rounded-2xl border border-c5/40 bg-c5/10 p-5" aria-live="polite">
            <p className="text-white/80">
              send exactly <strong className="text-white">{taka(amount)}</strong> with {method.name}
              {method.kind ? ` (${method.kind})` : ""} to:
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="font-mono text-2xl font-bold tracking-wide text-white sm:text-3xl">{method.account}</span>
              <CopyButton text={method.account} />
            </div>
            {instructions ? <p className="mt-4 text-sm leading-relaxed text-white/65">{instructions}</p> : null}
            <p className="mt-2 text-sm text-white/65">
              keep the SMS or receipt. you&apos;ll need the transaction ID in the next step.
            </p>
          </div>
        </Step>
      ) : null}

      <Step n="4" title="tell us it's done" color="text-c6">
        <div className="space-y-4">
          <Field
            label="transaction ID"
            htmlFor="transaction_ref"
            error={fe.transaction_ref}
            hint="from the payment SMS or app, e.g. 9F7K2LQ8XA. 4 to 64 characters."
          >
            <Input
              id="transaction_ref"
              name="transaction_ref"
              required
              minLength={4}
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              defaultValue={v.transaction_ref}
              className="font-mono"
              {...invalid(fe.transaction_ref, "transaction_ref")}
            />
          </Field>
          <Field
            label="number or account you paid from (optional)"
            htmlFor="payer_account"
            error={fe.payer_account}
            hint="helps us find your payment faster."
          >
            <Input
              id="payer_account"
              name="payer_account"
              maxLength={40}
              inputMode="tel"
              autoComplete="tel"
              defaultValue={v.payer_account}
              {...invalid(fe.payer_account, "payer_account")}
            />
          </Field>
          <Field label="note for us (optional)" htmlFor="note" error={fe.note} hint="anything we should know. 500 characters max.">
            <Textarea id="note" name="note" maxLength={500} rows={3} defaultValue={v.note} {...invalid(fe.note, "note")} />
          </Field>
        </div>
      </Step>

      <div className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-6">
        <p className="text-white/75">
          you&apos;re asking for <strong className="text-white">{PERIOD_WORDS[period].time} of premium</strong>
          {extending ? " added on to the time you have left" : ""} for <strong className="text-white">{taka(amount)}</strong>
          {method ? ` via ${method.name}` : ""}.
        </p>
        <SubmitButton size="lg" className="mt-5 w-full sm:w-auto" pendingLabel="sending…">
          send for checking
        </SubmitButton>
        <p className="mt-4 text-sm text-white/55">
          we check every payment by hand and switch premium on, usually within a day. nothing renews automatically.
        </p>
      </div>
    </form>
  );
}

function Step({ n, title, color, children }: { n: string; title: string; color: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-7">
      <h2 className="flex items-center gap-3 font-display text-2xl font-extrabold lowercase tracking-[-0.04em] sm:text-3xl">
        <span className={cn("font-display", color)} aria-hidden="true">
          {n}
        </span>
        <span className="sr-only">step {n}: </span>
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // no clipboard permission: say so, or the button looks dead
          setFailed(true);
        }
      }}
      className="label min-h-10 rounded-full border border-white/20 px-4 text-white/80 transition-colors hover:bg-white/10"
    >
      <span aria-live="polite">{copied ? "copied ✓" : failed ? "press and hold the number to copy" : "copy"}</span>
    </button>
  );
}
