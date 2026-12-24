"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";

/** Collapsible "Add …" box above a list. */
export function AddPanel(props: { title: string; startOpen: boolean; children: ReactNode }) {
  // decided once: adding the first record must not fold the box over its success message
  const [startOpen] = useState(props.startOpen);

  return (
    <details className="card group/add mb-4 p-0" open={startOpen || undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700"
        >
          <Plus className="size-4" />
        </span>
        {props.title}
        <ChevronDown
          className="ml-auto size-4 shrink-0 text-slate-500 transition-transform group-open/add:rotate-180"
          aria-hidden
        />
      </summary>
      {props.children}
    </details>
  );
}
