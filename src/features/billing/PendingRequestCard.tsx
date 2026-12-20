import type { Account } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import type { PaymentMethod } from "@/lib/public-data";
import { CancelRequestForm } from "./PendingRequest";
import { PERIOD_WORDS } from "./money";

type Pending = NonNullable<Account["pending_request"]>;

/** The one premium request that is waiting for a person to check it. */
export function PendingRequestCard({
  request,
  methods,
  back = "/upgrade",
  compact = false,
}: {
  request: Pending;
  methods: PaymentMethod[];
  back?: "/upgrade" | "/account";
  compact?: boolean;
}) {
  const method = methods.find((m) => m.id === request.payment_method)?.name ?? request.payment_method;
  return (
    <section className="rounded-3xl border border-c1/40 bg-c1/10 p-6 sm:p-7" aria-labelledby={`pending-${request.id}`}>
      <p className="label text-c1">⏳ waiting for review</p>
      <h2 id={`pending-${request.id}`} className="mt-2 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
        request sent
      </h2>
      <p className="mt-2 text-white/75">
        we&apos;re checking your payment. premium usually switches on within a day. you don&apos;t need to do anything.
      </p>
      <dl className={compact ? "mt-4 grid gap-2 text-sm" : "mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2"}>
        <Row k="plan" v={`premium · ${PERIOD_WORDS[request.billing_period].label}`} />
        <Row k="paid with" v={method} />
        <Row k="transaction ID" v={<span className="font-mono">{request.transaction_ref}</span>} />
        <Row k="sent" v={formatDateTime(request.created_at)} />
      </dl>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <CancelRequestForm requestId={request.id} back={back} />
        <p className="text-[13px] text-white/50">typo in the ID? cancel and send it again.</p>
      </div>
    </section>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="label text-white/45">{k}</dt>
      <dd className="mt-0.5 break-all text-white">{v}</dd>
    </div>
  );
}
