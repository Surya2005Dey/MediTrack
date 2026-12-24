import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, PageHeader } from "@/components/ui";
import { pharmacies } from "@/db/schema";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { updateSettings } from "./actions";

export const metadata: Metadata = { title: "Settings" };

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "BDT", "NPR", "PKR", "LKR"];

export default async function SettingsPage() {
  const owner = await requireOwner();
  const [pharmacy] = await db().select().from(pharmacies).where(eq(pharmacies.id, owner.pharmacyId));
  if (!pharmacy) return null;

  const zones = Array.from(
    new Set([pharmacy.timezone, "Asia/Kolkata", ...Intl.supportedValuesOf("timeZone")]),
  ).sort();

  return (
    <>
      <PageHeader title="Settings" description="Your pharmacy profile and alert rules." />

      <div className="card mb-6 max-w-3xl">
        <ActionForm
          action={updateSettings}
          className="grid grid-cols-1 items-end gap-4 md:grid-cols-2"
        >
          <h2 className="card-title col-span-full">Pharmacy profile</h2>
          <Field label="Pharmacy name">
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              defaultValue={pharmacy.name}
              className="input"
            />
          </Field>
          <Field label="Phone">
            <input name="phone" maxLength={30} defaultValue={pharmacy.phone ?? ""} className="input" />
          </Field>
          <Field label="Address" className="md:col-span-2">
            <textarea
              name="address"
              rows={2}
              maxLength={300}
              defaultValue={pharmacy.address ?? ""}
              className="input"
            />
          </Field>
          <Field label="Currency (changes the symbol only, amounts are not converted)">
            <select
              key={pharmacy.currency}
              name="currency"
              defaultValue={pharmacy.currency}
              className="input"
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Timezone">
            <select
              key={pharmacy.timezone}
              name="timezone"
              defaultValue={pharmacy.timezone}
              className="input"
            >
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
          <h2 className="card-title col-span-full mt-2 border-t border-slate-100 pt-5">
            Alert rules
          </h2>
          <Field label="Warn about expiry this many days ahead">
            <input
              name="expiryAlertDays"
              type="number"
              required
              min={1}
              max={365}
              defaultValue={pharmacy.expiryAlertDays}
              className="input"
            />
          </Field>
          <Field label="Days of sales each order should cover">
            <input
              name="coverDays"
              type="number"
              required
              min={1}
              max={180}
              defaultValue={pharmacy.coverDays}
              className="input"
            />
          </Field>
          <div className="col-span-full mt-2 border-t border-slate-100 pt-4">
            <SubmitButton>Save settings</SubmitButton>
          </div>
        </ActionForm>
      </div>
    </>
  );
}
