"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Search, ShoppingCart, Trash2 } from "lucide-react";
import { fitText } from "@/components/ui";
import { EmptyState } from "@/components/ui";
import { formatMoney, units } from "@/lib/format";
import { sellAction, type SellResult } from "./actions";

export interface CounterBatch {
  batchId: string;
  batchNo: string;
  expiry: string; // already formatted
  daysToExpiry: number;
  quantity: number;
  sellPrice: number;
}

export interface CounterMedicine {
  id: string;
  name: string;
  genericName?: string;
  unit: string;
  shelf?: string;
  available: number;
  batches: CounterBatch[]; // FEFO order, never expired
}

interface CartLine {
  medicineId: string;
  name: string; // kept in case the medicine disappears after a refresh
  quantity: string;
}

const MAX_MATCHES = 8;
const KEY_CAP =
  "rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans font-semibold whitespace-nowrap text-slate-700";

/** Preview of the server's FEFO rule: earliest expiry first. */
function allocate(batches: CounterBatch[], quantity: number) {
  const picks: { batch: CounterBatch; take: number }[] = [];
  let remaining = quantity;
  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, batch.quantity);
    picks.push({ batch, take });
    remaining -= take;
  }
  return picks;
}

export function Counter({
  medicines,
  currency,
}: {
  medicines: CounterMedicine[];
  currency: string;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [result, setResult] = useState<SellResult | null>(null);
  const [pending, startTransition] = useTransition();

  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRefs = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useRef<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!focusNext.current) return;
    const el = qtyRefs.current.get(focusNext.current);
    focusNext.current = null;
    el?.focus();
    el?.select();
  }, [cart]);

  const byId = new Map(medicines.map((m) => [m.id, m]));

  const needle = query.trim().toLowerCase();
  const matches = needle
    ? medicines
        .filter((m) => `${m.name} ${m.genericName ?? ""}`.toLowerCase().includes(needle))
        .slice(0, MAX_MATCHES)
    : [];
  const active = Math.min(highlight, Math.max(0, matches.length - 1));

  const rows = cart.map((line) => {
    const medicine = byId.get(line.medicineId);
    const available = medicine?.available ?? 0;
    const qty = Number(line.quantity);
    let problem = "";
    if (available === 0) problem = "No sellable stock left. Remove this item.";
    else if (!Number.isInteger(qty) || qty < 1) problem = "Enter a whole number of 1 or more.";
    else if (qty > available) problem = `Only ${units(available, medicine!.unit)} available.`;
    const picks = medicine && !problem ? allocate(medicine.batches, qty) : [];
    const amount = picks.reduce((n, p) => n + p.take * p.batch.sellPrice, 0);
    return { line, medicine, qty, problem, picks, amount };
  });
  const total = rows.reduce((n, r) => n + r.amount, 0);
  const canSell = rows.length > 0 && rows.every((r) => !r.problem);

  function add(medicine: CounterMedicine) {
    if (medicine.available === 0) return;
    setResult(null);
    focusNext.current = medicine.id;
    setCart((current) =>
      current.some((l) => l.medicineId === medicine.id)
        ? current.map((l) =>
            l.medicineId === medicine.id
              ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) }
              : l,
          )
        : [...current, { medicineId: medicine.id, name: medicine.name, quantity: "1" }],
    );
    setQuery("");
    setHighlight(0);
  }

  function setQuantity(medicineId: string, quantity: string) {
    setCart((current) =>
      current.map((l) => (l.medicineId === medicineId ? { ...l, quantity } : l)),
    );
  }

  function remove(medicineId: string) {
    setCart((current) => current.filter((l) => l.medicineId !== medicineId));
    searchRef.current?.focus();
  }

  function sell() {
    if (inFlight.current || !canSell) return;
    inFlight.current = true;
    setResult(null);
    startTransition(async () => {
      try {
        const res = await sellAction({
          customerName: customerName.trim() || undefined,
          lines: rows.map((r) => ({ medicineId: r.line.medicineId, quantity: r.qty })),
        });
        setResult(res);
        if (res.ok) {
          setCart([]);
          setCustomerName("");
          searchRef.current?.focus();
        }
      } catch (err) {
        unstable_rethrow(err);
        setResult({
          ok: false,
          error: "No reply from the server. Check recent bills before trying again.",
        });
      } finally {
        inFlight.current = false;
      }
    });
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight(Math.min(active + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight(Math.max(active - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (matches[active]) add(matches[active]);
    } else if (e.key === "Escape") {
      setQuery("");
    }
  }

  return (
    <div
      className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_22rem]"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          sell();
        }
      }}
    >
      <div className="min-w-0 space-y-4">
        <div className="card p-4 sm:p-5">
          <label className="label" htmlFor="medicine-search">
            Find a medicine
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              id="medicine-search"
              ref={searchRef}
              className="input min-h-12 pl-11 text-base sm:text-lg"
              placeholder="Type a name, then press Enter"
              autoFocus
              autoComplete="off"
              role="combobox"
              aria-expanded={matches.length > 0}
              aria-controls="medicine-matches"
              aria-activedescendant={matches[active] ? `match-${matches[active].id}` : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={onSearchKey}
            />
          </div>
          {needle && matches.length === 0 && (
            <p className="mt-2 text-sm text-slate-500">No medicine matches “{query.trim()}”.</p>
          )}
          <ul
            id="medicine-matches"
            role="listbox"
            className={matches.length ? "mt-2 space-y-1" : "hidden"}
          >
            {matches.map((m, i) => (
              <li
                key={m.id}
                id={`match-${m.id}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={m.available === 0}
                onMouseEnter={() => setHighlight(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(m);
                }}
                className={`flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg px-3 py-2 text-sm ${
                  i === active ? "bg-teal-50 ring-2 ring-teal-600 ring-inset" : ""
                } ${m.available === 0 ? "cursor-not-allowed" : "cursor-pointer"}`}
              >
                <span className="max-w-full min-w-0 wrap-break-word">
                  <span
                    className={`text-base font-semibold ${
                      m.available === 0 ? "text-slate-500" : "text-slate-900"
                    }`}
                  >
                    {m.name}
                  </span>
                  {m.genericName && <span className="text-slate-500"> · {m.genericName}</span>}
                </span>
                <span
                  className={`text-xs tabular-nums ${
                    m.available === 0 ? "font-semibold text-red-700" : "text-slate-600"
                  }`}
                >
                  {m.available === 0 ? "Out of stock" : units(m.available, m.unit)}
                  {m.shelf ? ` · shelf ${m.shelf}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="The bill is empty" icon={<ShoppingCart />}>
            Search above to add the first medicine.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {rows.map(({ line, medicine, problem, picks, amount }) => (
              <li
                key={line.medicineId}
                className={`card @container p-4 sm:p-5 ${problem ? "border-red-300" : ""}`}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <p className="min-w-0 basis-full text-lg font-semibold tracking-tight wrap-break-word text-slate-900 @md:flex-1 @md:basis-0">
                    {line.name}
                  </p>
                  <input
                    ref={(el) => {
                      if (el) qtyRefs.current.set(line.medicineId, el);
                      else qtyRefs.current.delete(line.medicineId);
                    }}
                    className="input min-h-11 w-24! text-right text-lg font-semibold tabular-nums sm:text-lg"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={medicine?.available}
                    aria-label={`Quantity of ${line.name}`}
                    aria-invalid={!!problem}
                    value={line.quantity}
                    onChange={(e) => setQuantity(line.medicineId, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                        searchRef.current?.focus();
                      }
                    }}
                  />
                  <p className="ml-auto min-w-24 text-right text-lg font-semibold tabular-nums @md:ml-0">
                    {formatMoney(amount, currency)}
                  </p>
                  <button
                    type="button"
                    className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                    aria-label={`Remove ${line.name}`}
                    onClick={() => remove(line.medicineId)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
                {problem ? (
                  <p className="notice notice-error mt-3 font-medium">{problem}</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {picks.map(({ batch, take }) => (
                      <li
                        key={batch.batchId}
                        className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border-l-4 px-3 py-2 ${
                          batch.daysToExpiry <= 30
                            ? "border-amber-500 bg-amber-50"
                            : "border-teal-600 bg-teal-50/70"
                        }`}
                      >
                        <span className="min-w-0 text-base wrap-break-word text-slate-800">
                          Pick <strong className="text-xl font-bold text-slate-900">{take}</strong>{" "}
                          from batch{" "}
                          <strong className="font-mono font-bold text-slate-900">
                            {batch.batchNo}
                          </strong>
                          {medicine?.shelf ? `, shelf ${medicine.shelf}` : ""}
                        </span>
                        <span className="text-sm text-slate-600">
                          exp {batch.expiry} · {formatMoney(batch.sellPrice, currency)} each
                        </span>
                        {batch.daysToExpiry <= 30 && (
                          <span className="badge-amber">
                            {batch.daysToExpiry === 0
                              ? "Expires today"
                              : `Expires in ${batch.daysToExpiry} day${batch.daysToExpiry === 1 ? "" : "s"}`}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <aside className="card h-fit min-w-0 space-y-4 p-4 sm:p-5 lg:sticky lg:top-4">
        <label className="block">
          <span className="label">Customer name (optional)</span>
          <input
            className="input"
            maxLength={100}
            autoComplete="off"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </label>
        <div className="@container rounded-xl bg-teal-950 px-4 py-4 text-right text-white">
          <span className="block text-left text-sm font-medium text-teal-200">Total</span>
          <span
            style={fitText(formatMoney(total, currency))}
            className="block text-[min(2.25rem,var(--fit))] leading-tight font-bold tracking-tight wrap-break-word tabular-nums xl:text-[min(2.75rem,var(--fit))]"
          >
            {formatMoney(total, currency)}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-lg w-full"
          disabled={!canSell || pending}
          onClick={sell}
        >
          {pending ? "Saving…" : "Complete sale"}
        </button>
        <p className="text-xs leading-6 text-slate-500">
          <kbd className={KEY_CAP}>Enter</kbd> adds a medicine or returns to search.{" "}
          <kbd className={KEY_CAP}>Ctrl + Enter</kbd> completes the sale.
        </p>
        {result && !result.ok && (
          <p role="alert" className="notice notice-error">
            {result.error}
          </p>
        )}
        {result?.ok && (
          <p role="status" className="notice notice-success">
            Bill #{result.billNo} saved: {formatMoney(result.totalAmount, currency)}.{" "}
            <Link href={`/sales/${result.saleId}`} className="font-semibold underline">
              View and print
            </Link>
          </p>
        )}
      </aside>
    </div>
  );
}
