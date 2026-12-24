import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { ChevronDown, Clock, Pencil, Truck, Undo2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AddPanel } from "@/components/add-panel";
import { EmptyState, Field, PageHeader } from "@/components/ui";
import { suppliers as supplierRows, type Supplier } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { saveSupplier } from "./actions";

export const metadata: Metadata = { title: "Suppliers" };

function SupplierFields({ s }: { s?: Supplier }) {
  return (
    <>
      <Field label="Supplier name">
        <input
          className="input"
          name="name"
          required
          minLength={2}
          maxLength={100}
          defaultValue={s?.name}
        />
      </Field>
      <Field label="Contact person">
        <input
          className="input"
          name="contactPerson"
          maxLength={80}
          defaultValue={s?.contactPerson ?? ""}
        />
      </Field>
      <Field label="Phone">
        <input className="input" name="phone" type="tel" maxLength={30} defaultValue={s?.phone ?? ""} />
      </Field>
      <Field label="Email">
        <input className="input" name="email" type="email" maxLength={200} defaultValue={s?.email ?? ""} />
      </Field>
      <Field label="Delivery time (days)">
        <input
          className="input"
          name="leadTimeDays"
          type="number"
          min={0}
          max={365}
          step={1}
          required
          defaultValue={s?.leadTimeDays ?? 3}
        />
      </Field>
      <Field label="Return at least this many days before expiry">
        <input
          className="input"
          name="returnWindowDays"
          type="number"
          min={0}
          max={365}
          step={1}
          required
          defaultValue={s?.returnWindowDays ?? 60}
        />
      </Field>
    </>
  );
}

export default async function SuppliersPage() {
  const user = await requireUser();
  const suppliers = await db()
    .select()
    .from(supplierRows)
    .where(eq(supplierRows.pharmacyId, user.pharmacyId))
    .orderBy(asc(supplierRows.name));
  const isOwner = user.role === "owner";

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Delivery time drives reorder advice; the return rule drives return deadlines."
      />

      {isOwner && (
        <AddPanel title="Add a supplier" startOpen={suppliers.length === 0}>
          <ActionForm
            action={saveSupplier}
            className="grid grid-cols-1 items-end gap-4 border-t border-slate-100 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3"
          >
            <SupplierFields />
            <div className="col-span-full">
              <SubmitButton>Add supplier</SubmitButton>
            </div>
          </ActionForm>
        </AddPanel>
      )}

      {suppliers.length === 0 ? (
        <EmptyState title="No suppliers yet" icon={<Truck />}>
          {isOwner ? "Add one above." : "Ask the owner to add one."}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {suppliers.map((s) => (
            <section key={s.id} className="card">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700"
                >
                  <Truck className="size-5" />
                </span>
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <h2 className="card-title">{s.name}</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {[s.contactPerson, s.phone, s.email].filter(Boolean).join(" · ") ||
                      "No contact details"}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="badge-gray">
                  <Clock className="size-3.5" aria-hidden />
                  Delivers in {s.leadTimeDays} days
                </span>
                <span className="badge-gray">
                  <Undo2 className="size-3.5" aria-hidden />
                  Return {s.returnWindowDays} days before expiry
                </span>
              </div>
              {isOwner && (
                <details className="group/edit mt-4 border-t border-slate-100 pt-3">
                  <summary className="btn-ghost -ml-3 list-none wrap-anywhere [&::-webkit-details-marker]:hidden">
                    <Pencil className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0">Edit {s.name}</span>
                    <ChevronDown
                      className="size-4 shrink-0 transition-transform group-open/edit:rotate-180"
                      aria-hidden
                    />
                  </summary>
                  <ActionForm
                    action={saveSupplier}
                    className="mt-3 grid grid-cols-1 items-end gap-4 sm:grid-cols-2"
                  >
                    <input type="hidden" name="supplierId" value={s.id} />
                    <SupplierFields s={s} />
                    <div className="col-span-full">
                      <SubmitButton>Save changes</SubmitButton>
                    </div>
                  </ActionForm>
                </details>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
