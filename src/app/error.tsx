"use client";

import Link from "next/link";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Logo } from "@/components/logo";

export default function Error({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <Logo />
      <div className="card flex w-full max-w-md flex-col items-center gap-3 px-6 py-10">
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"
        >
          <TriangleAlert className="size-7" />
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Something went wrong</h1>
        <p className="text-sm text-slate-500">
          The page could not be loaded. Your stock data has not been changed by this error page.
          Check your connection and try again.
        </p>
        {error.digest && (
          <p className="max-w-full font-mono text-xs break-all text-slate-500">
            Reference: {error.digest}
          </p>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => retry()} className="btn">
            Try again
          </button>
          <Link href="/" className="btn-secondary">
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
