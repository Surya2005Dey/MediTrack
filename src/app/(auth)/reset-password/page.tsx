import type { Metadata } from "next";
import Link from "next/link";
import { resetPassword } from "@/app/(auth)/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { isResetTokenValid } from "@/services/password-reset";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const valid = typeof token === "string" && (await isResetTokenValid(token));

  return (
    <div className="card sm:p-8">
      <h1 className="mb-6 text-2xl font-bold tracking-tight text-slate-900">
        Choose a new password
      </h1>
      {valid ? (
        <ActionForm action={resetPassword} className="space-y-4">
          <input type="hidden" name="token" value={token} />
          <Field label="New password (8 characters or more)">
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="input"
            />
          </Field>
          <Field label="Repeat the new password">
            <input
              name="confirm"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="input"
            />
          </Field>
          <SubmitButton className="btn btn-lg w-full">Save new password</SubmitButton>
        </ActionForm>
      ) : (
        <>
          <p className="notice notice-error">This link has expired or was already used.</p>
          <p className="mt-6 text-center text-sm">
            <Link href="/forgot-password" className="link">
              Ask for a new link
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
