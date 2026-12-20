import { Textarea } from "@/components/ui/field";
import { Badge, Notice } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { ActionForm } from "@/features/admin/ActionForm";
import { AdminHeader, AdminOnly } from "@/features/admin/AdminHeader";
import { decideRequestAction } from "@/features/admin/actions";
import { userLabels } from "@/features/admin/people";
import { taka } from "@/features/billing/money";
import { isStaff, requireStaff } from "@/lib/auth";
import { formatDateTime } from "@/lib/format-date";
import { getPublicSettings } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Premium requests" };

type RequestRow = {
  id: string;
  user_id: string;
  billing_period: "monthly" | "yearly";
  payment_method: string;
  payer_account: string | null;
  transaction_ref: string;
  amount: number | null;
  currency: string;
  note: string | null;
  status: "pending" | "approved" | "rejected" | "canceled";
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
};

const STATUS_TONE = { pending: "warn", approved: "success", rejected: "danger", canceled: "neutral" } as const;

export default async function AdminRequestsPage() {
  const account = await requireStaff("/admin/requests");
  if (!isStaff(account, ["admin"])) {
    return (
      <>
        <AdminHeader section="requests" title="premium requests" />
        <AdminOnly what="approving premium payments" />
      </>
    );
  }

  const supabase = await createClient();
  const cols = "id,user_id,billing_period,payment_method,payer_account,transaction_ref,amount,currency,note,status,reviewed_at,review_note,created_at";
  const [pendingRes, historyRes, settings] = await Promise.all([
    supabase.from("subscription_requests").select(cols).eq("status", "pending").order("created_at", { ascending: true }).limit(100),
    supabase.from("subscription_requests").select(cols).neq("status", "pending").order("created_at", { ascending: false }).limit(50),
    getPublicSettings(),
  ]);
  const pending = (pendingRes.data ?? []) as RequestRow[];
  const history = (historyRes.data ?? []) as RequestRow[];
  const people = await userLabels(supabase, [...pending, ...history].map((r) => r.user_id));
  const methodName = (id: string) => settings.payment.methods.find((m) => m.id === id)?.name ?? id;
  const who = (id: string) => {
    const p = people.get(id);
    return p ? [p.name, p.email].filter(Boolean).join(" · ") || id : `user ${id.slice(0, 8)}`;
  };
  const expected = (r: RequestRow) => (r.billing_period === "yearly" ? settings.prices.premium.yearly : settings.prices.premium.monthly);

  return (
    <>
      <AdminHeader section="requests" title="premium requests">
        check the payment in bKash / Nagad / the bank first, then approve. approving adds the time on after any premium they
        already have.
      </AdminHeader>

      {pendingRes.error || historyRes.error ? (
        <Notice tone="danger" role="alert" className="mt-8">
          couldn&apos;t load requests just now. refresh in a minute.
        </Notice>
      ) : null}

      <section aria-labelledby="pending-title" className="mt-8">
        <h2 id="pending-title" className="flex items-center gap-3 font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          waiting <span className="label rounded-full bg-c6 px-2.5 py-1 text-black">{pending.length}</span>
        </h2>
        {pending.length === 0 ? (
          <p className="mt-4 rounded-3xl border border-dashed border-white/15 px-6 py-10 text-center text-white/60">
            nothing waiting. inbox zero 🎉
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {pending.map((r) => {
              const amount = r.amount ?? expected(r);
              const mismatch = r.amount !== null && r.amount !== expected(r);
              return (
                <li key={r.id} className="rounded-3xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all text-lg font-semibold">{who(r.user_id)}</p>
                      <p className="text-sm text-white/50">sent {formatDateTime(r.created_at)}</p>
                    </div>
                    <p className="font-display text-4xl font-extrabold tracking-[-0.05em]">{taka(Number(amount))}</p>
                  </div>
                  <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <Item k="plan" v={`premium · ${r.billing_period}`} />
                    <Item k="paid with" v={methodName(r.payment_method)} />
                    <Item k="transaction ID" v={<span className="font-mono text-c1">{r.transaction_ref}</span>} />
                    <Item k="paid from" v={r.payer_account ?? "not given"} />
                  </dl>
                  {r.note ? <p className="mt-3 whitespace-pre-wrap rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/75">“{r.note}”</p> : null}
                  {mismatch ? (
                    <p className="mt-3 text-sm text-warn">⚠️ price was {taka(Number(r.amount))} when they asked; it&apos;s {taka(expected(r))} now.</p>
                  ) : null}
                  <ActionForm action={decideRequestAction} className="mt-5 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-end">
                    <input type="hidden" name="request_id" value={r.id} />
                    <div className="flex-1">
                      <label htmlFor={`note-${r.id}`} className="text-[13px] font-semibold">
                        note (optional, they can see it)
                      </label>
                      <Textarea id={`note-${r.id}`} name="note" maxLength={500} rows={1} className="mt-1.5 min-h-12" />
                    </div>
                    <div className="flex gap-2">
                      <SubmitButton name="decision" value="approve" pendingLabel="saving…">
                        approve ✅
                      </SubmitButton>
                      <SubmitButton name="decision" value="reject" variant="secondary" pendingLabel="saving…">
                        reject
                      </SubmitButton>
                    </div>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-title" className="mt-12">
        <h2 id="history-title" className="font-display text-3xl font-extrabold lowercase tracking-[-0.04em]">
          history
        </h2>
        <p className="mt-1 text-sm text-white/50">the latest 50 decided or canceled requests.</p>
        {history.length === 0 ? (
          <p className="mt-4 text-white/50">nothing yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-3xl border border-white/10">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="label text-white/45">
                <tr className="border-b border-white/10">
                  <th scope="col" className="px-4 py-3 font-normal">sent</th>
                  <th scope="col" className="px-4 py-3 font-normal">who</th>
                  <th scope="col" className="px-4 py-3 font-normal">plan</th>
                  <th scope="col" className="px-4 py-3 font-normal">paid</th>
                  <th scope="col" className="px-4 py-3 font-normal">transaction</th>
                  <th scope="col" className="px-4 py-3 font-normal">status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.id} className="border-b border-white/5 align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-white/60">{formatDateTime(r.created_at)}</td>
                    <td className="max-w-[220px] break-all px-4 py-3">{who(r.user_id)}</td>
                    <td className="px-4 py-3">{r.billing_period}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {r.amount !== null ? taka(Number(r.amount)) : "?"} · {methodName(r.payment_method)}
                    </td>
                    <td className="px-4 py-3 font-mono text-white/80">{r.transaction_ref}</td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                      {r.review_note ? <p className="mt-1.5 max-w-[200px] text-[13px] text-white/55">{r.review_note}</p> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Item({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="label text-white/45">{k}</dt>
      <dd className="mt-0.5 break-all">{v}</dd>
    </div>
  );
}
