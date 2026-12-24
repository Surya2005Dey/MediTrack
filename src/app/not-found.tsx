import Link from "next/link";
import { SearchX } from "lucide-react";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-10 text-center [main_&]:min-h-[60vh]">
      {/* inside the app shell the sidebar already shows the brand */}
      <div className="[main_main_&]:hidden">
        <Logo />
      </div>
      <div className="card flex w-full max-w-md flex-col items-center gap-3 px-6 py-10">
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700"
        >
          <SearchX className="size-7" />
        </span>
        <p className="badge-gray tabular-nums">404</p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Page not found</h1>
        <p className="text-sm text-slate-500">
          The page does not exist, or it belongs to another workspace.
        </p>
        <Link href="/dashboard" className="btn mt-3">
          Go to the dashboard
        </Link>
      </div>
    </main>
  );
}
