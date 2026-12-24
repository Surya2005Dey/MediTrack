import Link from "next/link";
import {
  ArrowRight,
  BellRing,
  Boxes,
  Building2,
  CalendarX2,
  FileDown,
  ListChecks,
  PackageCheck,
  PackageX,
  Pill,
  SearchCheck,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import { Logo } from "@/components/logo";

// the demo button depends on a runtime setting
export const dynamic = "force-dynamic";

const PROBLEMS = [
  {
    icon: CalendarX2,
    title: "Medicines expire on the shelf",
    body: "Stock is bought, forgotten and written off. The money is gone before anyone notices.",
  },
  {
    icon: PackageX,
    title: "Fast sellers run out",
    body: "A customer asks, the shelf is empty, and they go to the shop down the road.",
  },
  {
    icon: Boxes,
    title: "Too much gets ordered",
    body: "Cash sits locked in slow stock, which then becomes next year's expiry loss.",
  },
];

const FEATURES = [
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
  {
    icon: PackageCheck,
    title: "First expiry, first out",
    body: "The sale screen picks the earliest-expiry batch and refuses expired stock.",
  },
  {
    icon: ShieldCheck,
    title: "No double selling",
    body: "Two counters selling the last strip at the same moment cannot both succeed.",
  },
  {
    icon: SearchCheck,
    title: "Batch recall trace",
    body: "See what is left of a recalled batch and which bills sold it.",
  },
  {
    icon: Building2,
    title: "Private workspaces",
    body: "Every pharmacy's data is kept separate, with owner and staff roles.",
  },
  {
    icon: FileDown,
    title: "CSV and PDF reports",
    body: "Stock, expiry risk, sales, purchases and losses, ready to print or share.",
  },
];

const STEPS = [
  ["Add stock with batch and expiry", "Record each delivery with its supplier, batch number and price."],
  ["Sell from the counter", "Stock reduces batch by batch, and your real selling speed is learned."],
  ["Act on today's list", "Return, discount or reorder before the loss happens."],
];

const EXAMPLE = [
  ["In stock", "500 tablets"],
  ["Expires in", "90 days"],
  ["Selling", "2 a day"],
  ["Will sell in time", "about 180"],
];

const HEADING = "text-2xl font-bold tracking-tight text-balance text-slate-900 sm:text-3xl";

export default function Home() {
  const demo = process.env.ENABLE_DEMO === "true";

  return (
    <div className="bg-white">
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <nav className="flex gap-2">
            <Link href="/login" className="btn-secondary">
              Sign in
            </Link>
            <Link href="/register" className="btn hidden sm:inline-flex">
              Create workspace
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative isolate overflow-hidden border-b border-slate-200/70 bg-linear-to-b from-teal-50 to-(--background)">
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,rgb(15_118_110/0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgb(15_118_110/0.08)_1px,transparent_1px)] mask-[linear-gradient(to_bottom,black,transparent_85%)] bg-size-[44px_44px]"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-12 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-20">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 shadow-xs">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-teal-600" />
                For small pharmacies and clinic dispensaries
              </p>
              <h1 className="mt-5 text-4xl leading-[1.1] font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-[3.5rem]">
                Know which medicines will expire unsold,{" "}
                <span className="text-teal-700">while you can still act.</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-600">
                A date alert says a batch expires soon. MediTrack says how much of it you will not
                sell, what that costs, and what to do today.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Link href="/register" className="btn btn-lg">
                  Start your workspace <ArrowRight className="size-4" aria-hidden />
                </Link>
                {demo && (
                  <Link href="/login" className="btn-secondary btn-lg">
                    Try the demo
                  </Link>
                )}
              </div>
            </div>

            <figure className="w-full max-w-xl min-w-0 justify-self-center overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl shadow-teal-950/10">
              <figcaption className="flex items-center gap-3 bg-teal-950 px-5 py-3.5 text-xs font-semibold tracking-wide text-teal-50 uppercase">
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-300 text-teal-950"
                >
                  <Pill className="size-4" />
                </span>
                Worked example (illustration)
              </figcaption>

              <div className="space-y-3 bg-(--background) p-3 sm:p-4">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  {EXAMPLE.map(([term, value]) => (
                    <div
                      key={term}
                      className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs"
                    >
                      <dt className="text-xs font-medium text-slate-500">{term}</dt>
                      <dd className="mt-1 text-lg font-bold tracking-tight text-slate-900 tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="rounded-xl border border-slate-200/80 bg-white p-3 shadow-xs">
                  {/* 180 of 500 sell in time, 320 are left over */}
                  <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                    <span className="w-[36%] bg-emerald-500" />
                    <span className="flex-1 bg-red-500" />
                  </div>
                  <ul className="mt-2.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-slate-600">
                    <li className="flex items-center gap-1.5">
                      <span aria-hidden className="size-2 rounded-full bg-emerald-500" />
                      About 180 sell in time
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span aria-hidden className="size-2 rounded-full bg-red-500" />
                      About 320 left over
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                  <p className="text-sm font-medium text-red-800">
                    Money at risk at ₹4 cost per tablet
                  </p>
                  <p className="mt-1 text-4xl font-bold tracking-tight text-red-700 tabular-nums">
                    ₹1,280
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-red-800">
                    About 320 tablets will be left over. If the supplier needs returns 60 days before
                    expiry, you have 30 days to send them back.
                  </p>
                </div>

                {/* repeats the sentence above as a picture, so screen readers skip it */}
                <div
                  aria-hidden
                  className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs shadow-xs"
                >
                  <div className="grid grid-cols-[1fr_2fr]">
                    <span className="h-2 rounded-l-full bg-amber-400" />
                    <span className="h-2 rounded-r-full border-l-2 border-amber-700 bg-slate-200" />
                  </div>
                  <div className="mt-2 grid grid-cols-[1fr_2fr] text-slate-500">
                    <span>Today</span>
                    <span className="flex flex-wrap justify-between gap-x-2">
                      <span className="font-semibold text-amber-800">Return by day 30</span>
                      <span>Expiry day 90</span>
                    </span>
                  </div>
                </div>
              </div>
            </figure>
          </div>
        </section>

        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className={HEADING}>Where the money leaks</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {PROBLEMS.map(({ icon: Icon, title, body }) => (
                <div key={title} className="card sm:p-6">
                  <span
                    aria-hidden
                    className="flex size-11 items-center justify-center rounded-xl bg-slate-900 text-white"
                  >
                    <Icon className="size-5" />
                  </span>
                  <h3 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-y border-slate-200/70 bg-(--background) py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className={HEADING}>What MediTrack does about it</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <div key={title} className="card">
                  <span
                    aria-hidden
                    className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-600/15 ring-inset"
                  >
                    <Icon className="size-5" />
                  </span>
                  <h3 className="card-title mt-4">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className={HEADING}>How it works</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3 md:gap-6">
              {STEPS.map(([title, body], i) => (
                <li key={title} className="flex gap-4 md:block">
                  <div className="flex items-center gap-4">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-teal-700 font-bold text-white tabular-nums ring-4 ring-teal-100">
                      {i + 1}
                    </span>
                    {i < STEPS.length - 1 && (
                      <span aria-hidden className="hidden h-px flex-1 bg-slate-200 md:block" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold tracking-tight text-slate-900 md:mt-5 md:text-lg">
                      {title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="px-4 pb-16 sm:pb-20">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-7 rounded-3xl bg-linear-to-br from-teal-900 to-teal-950 px-6 py-12 text-center sm:px-10 sm:py-16">
            <h2 className="max-w-2xl text-2xl font-bold tracking-tight text-balance text-white sm:text-4xl">
              Stop losing money to expired and missing medicines.
            </h2>
            <Link
              href="/register"
              className="btn btn-lg max-w-full bg-white text-teal-950 hover:bg-teal-50 focus-visible:outline-teal-300 active:bg-teal-100"
            >
              Create your pharmacy workspace
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/70 bg-(--background)">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-slate-600 md:flex-row md:items-center md:justify-between md:gap-10">
          <Logo />
          <p className="max-w-xl md:text-right">
            MediTrack forecasts are estimates from your recent sales. Always check stock and supplier
            terms before acting.
          </p>
        </div>
      </footer>
    </div>
  );
}
