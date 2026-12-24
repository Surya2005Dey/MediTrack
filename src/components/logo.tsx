import { Pill } from "lucide-react";

/** Brand mark and name. `light` is for dark backgrounds. */
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className={`flex size-8 items-center justify-center rounded-lg ${
          light ? "bg-teal-300 text-teal-950" : "bg-teal-700 text-white"
        }`}
      >
        <Pill className="size-4.5" />
      </span>
      <span
        className={`text-lg font-bold tracking-tight ${light ? "text-white" : "text-slate-900"}`}
      >
        MediTrack
      </span>
    </span>
  );
}
