import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { login, startDemo } from "@/app/(auth)/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string | string[] }>;
}) {
  const { reset } = await searchParams;
  if (await getCurrentUser()) redirect("/dashboard");
  const demo = process.env.ENABLE_DEMO === "true";

  return (
    <div className="space-y-4">
      <div className="card sm:p-8">
        <h1 className="mb-6 text-2xl font-bold tracking-tight text-slate-900">Sign in</h1>
        {reset === "1" && (
          <p role="status" className="notice notice-success mb-4">
            Password changed. Sign in with your new password.
          </p>
        )}
        <ActionForm action={login} className="space-y-4">
          <Field label="Email">
            <input name="email" type="email" required autoComplete="email" className="input" />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="input"
            />
          </Field>
          <p className="text-right text-sm">
            <Link href="/forgot-password" className="link">
              Forgot password?
            </Link>
          </p>
          <SubmitButton className="btn btn-lg w-full">Sign in</SubmitButton>
        </ActionForm>
        <p className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-500">
          New pharmacy?{" "}
          <Link href="/register" className="link">
            Create a workspace
          </Link>
        </p>
      </div>

      {demo && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 p-5 sm:px-8 sm:py-6">
          <h2 className="card-title">Just looking?</h2>
          <p className="mt-1 mb-4 text-sm text-slate-600">
            Open a private sample pharmacy. No sign-up needed.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <ActionForm action={startDemo} className="space-y-2">
              <input type="hidden" name="role" value="owner" />
              <SubmitButton className="btn-secondary w-full">Try the demo as owner</SubmitButton>
            </ActionForm>
            <ActionForm action={startDemo} className="space-y-2">
              <input type="hidden" name="role" value="staff" />
              <SubmitButton className="btn-secondary w-full">Try the demo as staff</SubmitButton>
            </ActionForm>
          </div>
        </div>
      )}
    </div>
  );
}
