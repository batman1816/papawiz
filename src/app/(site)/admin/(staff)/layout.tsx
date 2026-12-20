import type { Metadata } from "next";
import { AdminNav } from "@/features/admin/AdminNav";
import { isStaff, requireStaff } from "@/lib/auth";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · PapaWiz" }, robots: { index: false } };

/** Staff only: signed-out visitors go to sign-in, everyone else gets a 404. Each page checks again. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const account = await requireStaff("/admin");
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-8 md:px-6 lg:py-14">
      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
        <AdminNav isAdmin={isStaff(account, ["admin"])} roles={account.roles} />
        <div className="mt-6 min-w-0 lg:mt-0">{children}</div>
      </div>
    </div>
  );
}
