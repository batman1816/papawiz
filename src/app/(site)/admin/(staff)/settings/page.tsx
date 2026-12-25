import { Notice } from "@/components/ui/misc";
import { AdminHeader } from "@/features/admin/AdminHeader";
import { NoticeForm, PaymentForm, PricesForm } from "@/features/admin/SettingsForms";
import { isStaff, requireStaff } from "@/lib/auth";
import type { PaymentSettings, Prices } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

const DEFAULT_PRICES: Prices = { currency: "BDT", premium: { monthly: 599, yearly: 5990 }, confirmed_by_owner: false };

export default async function AdminSettingsPage() {
  const account = await requireStaff("/admin/settings");
  const isAdmin = isStaff(account, ["admin"]);
  // Read live (not the public cache) so the form always shows what is saved.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("app_settings")
    .select("key,value")
    .in("key", ["billing.prices", "billing.payment", "site.notice"]);
  const map = new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const prices = (map.get("billing.prices") as Prices | undefined) ?? DEFAULT_PRICES;
  const payment = (map.get("billing.payment") as PaymentSettings | undefined) ?? { methods: [], instructions: "" };
  const notice = (map.get("site.notice") as { text?: string | null } | undefined)?.text ?? null;

  return (
    <>
      <AdminHeader section="settings" title="settings">
        prices, payment accounts and the site banner. saving updates the public pages straight away.
      </AdminHeader>
      <div className="mt-8 space-y-5">
        {!isAdmin ? (
          <Notice tone="warn" title="look, don't touch 🔒">
            only admins can save settings. if you try, the database will say no.
          </Notice>
        ) : null}
        {error ? (
          <Notice tone="danger" role="alert">
            couldn&apos;t load settings just now. refresh before editing.
          </Notice>
        ) : (
          <>
            <PricesForm prices={prices} />
            <PaymentForm payment={payment} />
            <NoticeForm text={notice} />
          </>
        )}
      </div>
    </>
  );
}
