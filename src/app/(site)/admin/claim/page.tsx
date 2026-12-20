import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { AuthHeading } from "@/features/auth/AuthHeading";
import { ClaimForm } from "@/features/admin/ClaimForm";
import { getAccount, isStaff, requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Claim admin", robots: { index: false } };

export default async function ClaimAdminPage() {
  await requireUser("/admin/claim");
  const account = await getAccount();
  const already = isStaff(account, ["admin"]);
  return (
    <div className="flex flex-1 justify-center px-5 py-14 sm:py-20">
      <div className="w-full max-w-[400px]">
        <AuthHeading eyebrow="admin setup" title={already ? "you're in" : "claim admin"} sticker="crystal">
          {already
            ? "you're already an admin. nothing to claim."
            : "first time setting up papawiz? enter the one-time code to become the first admin."}
        </AuthHeading>
        {already ? (
          <ButtonLink href="/admin" className="w-full">
            open admin →
          </ButtonLink>
        ) : (
          <ClaimForm />
        )}
      </div>
    </div>
  );
}
