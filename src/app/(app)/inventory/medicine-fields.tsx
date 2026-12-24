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
      <Field label="Unit counted in">
        <input
          className="input"
          name="unit"
          required
          maxLength={20}
          defaultValue={values.unit ?? "tablet"}
        />
      </Field>
      <Field label="Shelf">
        <input className="input" name="shelf" maxLength={30} defaultValue={values.shelf} />
      </Field>
      <Field label="Minimum stock">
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
