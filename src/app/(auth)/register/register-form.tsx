"use client";

import { useSyncExternalStore } from "react";
import { register } from "@/app/(auth)/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";

const CURRENCIES = [
  ["INR", "Indian rupee"],
  ["BDT", "Bangladeshi taka"],
  ["NPR", "Nepalese rupee"],
  ["PKR", "Pakistani rupee"],
  ["LKR", "Sri Lankan rupee"],
  ["USD", "US dollar"],
  ["EUR", "Euro"],
  ["GBP", "Pound sterling"],
];

const subscribe = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => "Asia/Kolkata";

export function RegisterForm() {
  const timezone = useSyncExternalStore(subscribe, browserZone, serverZone);

  return (
    <ActionForm action={register} className="space-y-4">
      <input type="hidden" name="timezone" value={timezone} />
      <Field label="Pharmacy name">
        <input name="pharmacyName" required minLength={2} maxLength={100} className="input" />
      </Field>
      <Field label="Your name">
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          className="input"
        />
      </Field>
      <Field label="Email">
        <input
          name="email"
          type="email"
          required
          maxLength={200}
          autoComplete="email"
          className="input"
        />
      </Field>
      <Field label="Password (8 characters or more)">
        <input
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          className="input"
        />
      </Field>
      <Field label="Currency">
        <select name="currency" defaultValue="INR" className="input">
          {CURRENCIES.map(([code, label]) => (
            <option key={code} value={code}>
              {code} – {label}
            </option>
          ))}
        </select>
      </Field>
      <SubmitButton className="btn btn-lg w-full">Create workspace</SubmitButton>
    </ActionForm>
  );
}
