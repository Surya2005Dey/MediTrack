import Link from "next/link";
import { BellRing, ListChecks, TrendingDown } from "lucide-react";
import { Logo } from "@/components/logo";

const HIGHLIGHTS = [
  {
    icon: TrendingDown,
    title: "Money at risk",
    body: "Sales speed, batch expiry and quantity combined into one number: what will go to waste.",
  },
  {
    icon: ListChecks,
    title: "Action center",
    body: "A short to-do list: return this, sell that first, reorder this, stop buying that.",
  },
  {
    icon: BellRing,
    title: "Return deadlines",
    body: "Each supplier's return window is tracked, so you act while credit is still possible.",
  },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* side panel on wide screens; small screens get the form only */}
      <aside className="hidden flex-col justify-between gap-10 bg-linear-to-br from-teal-900 to-teal-950 p-10 text-white lg:flex xl:p-14">
        <Link href="/" className="self-start rounded-lg focus-visible:outline-teal-300">
          <Logo light />
        </Link>
        <div className="max-w-md">
          <p className="text-3xl leading-tight font-bold tracking-tight text-balance">
            Stop losing money to expired and missing medicines.
          </p>
          <ul className="mt-10 space-y-6">
            {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-teal-200"
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-teal-100/80">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="max-w-md text-xs leading-relaxed text-teal-100/70">
          MediTrack forecasts are estimates from your recent sales. Always check stock and supplier
          terms before acting.
        </p>
      </aside>

      <main className="flex min-w-0 flex-col items-center justify-center px-4 py-10">
        <Link href="/" className="mb-6 rounded-lg lg:hidden">
          <Logo />
        </Link>
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
