import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requestPasswordReset } from "@/app/(auth)/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { resetMode } from "@/services/password-reset";

export const metadata: Metadata = { title: "Forgot password" };

export default async function ForgotPasswordPage() {
  if (await getCurrentUser()) redirect("/dashboard");

  return (
    <div className="card sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Forgot your password?</h1>
      {resetMode() === "off" ? (
        <p className="notice notice-warn mt-4">
          Password reset by email is not set up on this server. Staff can ask the pharmacy owner
          for a new password. Owners should contact whoever runs this site.
        </p>
      ) : (
        <>
          <p className="mt-1.5 mb-6 text-sm text-slate-500">
            Enter your email and we will send you a link to choose a new one.
          </p>
          <ActionForm action={requestPasswordReset} className="space-y-4">
            <Field label="Email">
              <input name="email" type="email" required autoComplete="email" className="input" />
            </Field>
            <SubmitButton className="btn btn-lg w-full">Send reset link</SubmitButton>
          </ActionForm>
        </>
      )}
      <p className="mt-6 border-t border-slate-100 pt-5 text-center text-sm">
        <Link href="/login" className="link">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
