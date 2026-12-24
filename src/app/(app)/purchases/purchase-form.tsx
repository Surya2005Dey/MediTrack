"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { Field } from "@/components/ui";
import type { ActionState } from "@/lib/errors";
import { receive, type PurchaseForm as PurchaseInput } from "./actions";

export interface MedicineOption {
  id: string;
  name: string;
  unit: string;
  /** last prices, in rupees. lastCost is only sent to owners */
  lastSell?: string;
  lastCost?: string;
}

type Line = PurchaseInput["lines"][number] & { key: number };

export function PurchaseForm({
  medicines,
  suppliers,
  minExpiry,
  initialMedicineId,
  initialSupplierId,
}: {
  medicines: MedicineOption[];
  suppliers: { id: string; name: string }[];
  minExpiry: string;
  initialMedicineId: string;
  initialSupplierId: string;
}) {
  const byId = new Map(medicines.map((m) => [m.id, m]));

  function blankLine(key: number, medicineId = ""): Line {
    const m = byId.get(medicineId);
    return {
      key,
      medicineId,
      batchNo: "",
      expiryDate: "",
      quantity: "",
      costPrice: m?.lastCost ?? "",
      sellPrice: m?.lastSell ?? "",
    };
  }

  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [blankLine(0, initialMedicineId)]);
  const [nextKey, setNextKey] = useState(1);
  const [state, setState] = useState<ActionState>({});
  const [pending, startTransition] = useTransition();

  function update(key: number, patch: Partial<Line>) {
    setState({});
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      try {
        const result = await receive({
          supplierId,
          invoiceNo,
          lines: lines.map((l) => ({
            medicineId: l.medicineId,
            batchNo: l.batchNo,
            expiryDate: l.expiryDate,
            quantity: l.quantity,
            costPrice: l.costPrice,
            sellPrice: l.sellPrice,
          })),
        });
        setState(result);
        if (result.ok) {
          setInvoiceNo("");
          setLines([blankLine(nextKey)]);
          setNextKey(nextKey + 1);
        }
      } catch (err) {
        unstable_rethrow(err);
        // the typed lines stay, so nothing has to be entered again
        setState({ error: "No reply from the server. Check recent stock-ins before trying again." });
      }
    });
  }

  return (
    <form onSubmit={submit} className="card p-4 sm:p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Supplier">
          <select
            className="input"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
          >
            <option value="">No supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Invoice number (optional)">
          <input
            className="input"
            maxLength={60}
            value={invoiceNo}
            onChange={(e) => setInvoiceNo(e.target.value)}
          />
        </Field>
      </div>
      {!supplierId && (
        <p className="notice notice-warn mt-3 flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Choose a supplier to get return-by reminders for these batches.
        </p>
      )}

      <div className="mt-5 space-y-4">
        {lines.map((l, i) => {
          const unit = byId.get(l.medicineId)?.unit;
          const belowCost =
            l.costPrice !== "" && l.sellPrice !== "" && Number(l.sellPrice) < Number(l.costPrice);
          return (
            <fieldset
              key={l.key}
              className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4"
            >
              <legend className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-900 ring-1 ring-teal-600/20 ring-inset">
                Line {i + 1}
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Medicine">
                  <select
                    className="input"
                    required
                    value={l.medicineId}
                    onChange={(e) => {
                      const m = byId.get(e.target.value);
                      update(l.key, {
                        medicineId: e.target.value,
                        costPrice: m?.lastCost ?? "",
                        sellPrice: m?.lastSell ?? "",
                      });
                    }}
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    {medicines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Batch number">
                  <input
                    className="input font-mono uppercase"
                    required
                    maxLength={40}
                    value={l.batchNo}
                    onChange={(e) => update(l.key, { batchNo: e.target.value })}
                  />
                </Field>
                <Field label="Expiry date">
                  <input
                    className="input"
                    type="date"
                    required
                    min={minExpiry}
                    value={l.expiryDate}
                    onChange={(e) => update(l.key, { expiryDate: e.target.value })}
                  />
                </Field>
                <Field label={unit ? `Quantity (${unit})` : "Quantity"}>
                  <input
                    className="input"
                    type="number"
                    required
                    min={1}
                    step={1}
                    value={l.quantity}
                    onChange={(e) => update(l.key, { quantity: e.target.value })}
                  />
                </Field>
                <Field label="Cost price per unit">
                  <input
                    className="input"
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={l.costPrice}
                    onChange={(e) => update(l.key, { costPrice: e.target.value })}
                  />
                </Field>
                <Field label="Selling price per unit">
                  <input
                    className="input"
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={l.sellPrice}
                    onChange={(e) => update(l.key, { sellPrice: e.target.value })}
                  />
                </Field>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-sm font-medium text-amber-800">
                  {belowCost && <TriangleAlert className="size-4 shrink-0" aria-hidden />}
                  {belowCost ? "The selling price is below the cost price." : ""}
                </p>
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="btn-danger ml-auto"
                    onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                    Remove line {i + 1}
                  </button>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>

      {state.error && (
        <p role="alert" className="notice notice-error mt-4">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="notice notice-success mt-4">
          {state.message}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
        <button
          type="button"
          className="btn-secondary"
          disabled={lines.length >= 100}
          onClick={() => {
            setLines((all) => [...all, blankLine(nextKey)]);
            setNextKey(nextKey + 1);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Add line
        </button>
        <button type="submit" className="btn btn-lg w-full sm:w-auto" disabled={pending}>
          {pending ? "Please wait…" : "Receive stock"}
        </button>
      </div>
    </form>
  );
}
