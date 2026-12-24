import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { changeOwnPassword } from "./actions";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <>
      <PageHeader title="Your account" description={`${user.name} · ${user.email}`} />
      <div className="card max-w-3xl">
        <div className="mb-4 flex items-center gap-3">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"
          >
            <KeyRound className="size-5" />
          </span>
          <h2 className="card-title">Change your password</h2>
        </div>
        {user.pharmacy.isDemo ? (
          <p className="notice notice-info">Passwords cannot be changed in the demo.</p>
        ) : (
          <ActionForm
            action={changeOwnPassword}
            className="grid grid-cols-1 items-end gap-4 md:grid-cols-2"
          >
            <Field label="Current password">
              <input
                name="current"
                type="password"
                required
                autoComplete="current-password"
                className="input"
              />
            </Field>
            <Field label="New password (8 characters or more)">
              <input
                name="next"
                type="password"
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                className="input"
              />
            </Field>
            <div className="md:col-span-2">
              <SubmitButton>Change password</SubmitButton>
            </div>
          </ActionForm>
        )}
      </div>
    </>
  );
}
