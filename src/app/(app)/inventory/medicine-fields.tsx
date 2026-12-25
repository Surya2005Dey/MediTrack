import { Field } from "@/components/ui";

const FORMS = [
  "Tablet",
  "Capsule",
  "Syrup",
  "Injection",
  "Sachet",
  "Ointment",
  "Drops",
  "Inhaler",
  "Other",
];

const UNITS = ["tablet", "capsule", "strip", "bottle", "vial", "sachet", "tube", "piece"];

export interface MedicineValues {
  name?: string;
  genericName?: string;
  form?: string;
  unit?: string;
  shelf?: string;
  reorderLevel?: number;
}

export function MedicineFields({ values = {} }: { values?: MedicineValues }) {
  const form = values.form ?? "Tablet";
  const forms = FORMS.includes(form) ? FORMS : [form, ...FORMS];
  return (
    <>
      <Field label="Name and strength">
        <input
          className="input"
          name="name"
          required
          minLength={2}
          maxLength={100}
          placeholder="Paracetamol 650"
          defaultValue={values.name}
        />
      </Field>
      <Field label="Generic name">
        <input
          className="input"
          name="genericName"
          maxLength={100}
          defaultValue={values.genericName}
        />
      </Field>
      <Field label="Form">
        {/* keyed so a saved change survives React's form reset */}
        <select className="input" name="form" key={form} defaultValue={form}>
          {forms.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </Field>
      <Field label="Unit (such as tablet)">
        <input
          className="input"
          name="unit"
          required
          maxLength={20}
          pattern="[^0-9]+"
          title="A word such as tablet, strip or bottle. No numbers."
          list="medicine-units"
          defaultValue={values.unit ?? "tablet"}
        />
        <datalist id="medicine-units">
          {UNITS.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
      </Field>
      <Field label="Shelf">
        <input className="input" name="shelf" maxLength={30} defaultValue={values.shelf} />
      </Field>
      <Field label="Minimum stock (to warn me)">
        <input
          className="input"
          name="reorderLevel"
          type="number"
          min={0}
          step={1}
          required
          defaultValue={values.reorderLevel ?? 0}
        />
      </Field>
    </>
  );
}

/** The first batch of a new medicine, or one more of a medicine that is already listed. */
export function StockFields({
  minExpiry,
  suppliers,
}: {
  minExpiry: string;
  suppliers: { id: string; name: string }[];
}) {
  return (
    <fieldset className="col-span-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
      <legend className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-900 ring-1 ring-teal-600/20 ring-inset">
        Stock you have now
      </legend>
      <p className="mb-3 text-sm text-slate-600">
        Copy the expiry date and batch number from the pack. If the medicine is already in your
        inventory, this stock is added to it. Leave this part empty only if you have none yet.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Quantity">
          <input className="input" name="quantity" type="number" min={1} step={1} />
        </Field>
        <Field label="Expiry date">
          <input className="input" name="expiryDate" type="date" min={minExpiry} />
        </Field>
        <Field label="Batch number">
          <input className="input font-mono uppercase" name="batchNo" maxLength={40} />
        </Field>
        <Field label="Cost price per unit">
          <input className="input" name="costPrice" type="number" min={0} step="0.01" />
        </Field>
        <Field label="Selling price per unit">
          <input className="input" name="sellPrice" type="number" min={0} step="0.01" />
        </Field>
        <Field label="Supplier">
          <select className="input" name="supplierId" defaultValue="">
            <option value="">No supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </fieldset>
  );
}
