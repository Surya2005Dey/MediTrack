import type { CSSProperties, ReactNode } from "react";
import { Inbox } from "lucide-react";

export function PageHeader(props: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
          {props.title}
        </h1>
        {props.description && <p className="mt-1 text-sm text-slate-500">{props.description}</p>}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2 print:hidden">{props.actions}</div>}
    </div>
  );
}

export function SectionHeader(props: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight">
          {props.title}
        </h2>
        {props.description && <p className="mt-0.5 text-sm text-slate-500">{props.description}</p>}
      </div>
      {props.actions && <div className="flex flex-wrap gap-2">{props.actions}</div>}
    </div>
  );
}

const TONES = {
  default: { value: "text-slate-900", icon: "bg-slate-100 text-slate-600" },
  red: { value: "text-red-700", icon: "bg-red-50 text-red-700" },
  amber: { value: "text-amber-700", icon: "bg-amber-50 text-amber-700" },
  green: { value: "text-emerald-700", icon: "bg-emerald-50 text-emerald-700" },
};

/**
 * Sets `--fit`, the largest font size at which a long figure still fits on one line.
 * Use as `text-[min(2rem,var(--fit))]` inside an `@container` box.
 */
export function fitText(value: ReactNode): CSSProperties {
  const length = typeof value === "string" ? value.length : 0;
  return { "--fit": `${length ? (170 / length).toFixed(2) : 100}cqi` } as CSSProperties;
}

export function Stat(props: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: keyof typeof TONES;
  icon?: ReactNode;
}) {
  const tone = TONES[props.tone ?? "default"];
  return (
    <div className="card @container">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{props.label}</p>
        {props.icon && (
          <span
            aria-hidden
            className={`flex size-9 shrink-0 items-center justify-center rounded-xl [&>svg]:size-4.5 ${tone.icon}`}
          >
            {props.icon}
          </span>
        )}
      </div>
      <p
        style={fitText(props.value)}
        className={`mt-2 text-[min(1.875rem,var(--fit))] leading-tight font-bold tracking-tight wrap-break-word tabular-nums ${tone.value}`}
      >
        {props.value}
      </p>
      {props.hint && <p className="mt-1 text-xs text-slate-500">{props.hint}</p>}
    </div>
  );
}

export function EmptyState(props: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <span
        aria-hidden
        className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-teal-50 text-teal-700 [&>svg]:size-5"
      >
        {props.icon ?? <Inbox />}
      </span>
      <p className="font-semibold text-slate-800">{props.title}</p>
      {props.children && <div className="mt-1.5 text-sm text-slate-500">{props.children}</div>}
    </div>
  );
}

export function Field(props: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${props.className ?? ""}`}>
      <span className="label">{props.label}</span>
      {props.children}
    </label>
  );
}
