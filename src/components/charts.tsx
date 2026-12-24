"use client";

import { useState, type ReactNode } from "react";
import { ChartColumn, ChevronDown, Table2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/lib/format";
import type { DailySales, ExpiryBucket, MonthlyLoss, TopSeller } from "@/services/analytics";

// validated for colour-blind separation on white; every chart also has a table view
const BLUE = "#257de0";
const ORANGE = "#f47230";
const CRITICAL = "#dc3c3d"; // status colour, only ever next to the word "Expired"
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#e7e7e7";
const HOVER = "#f1f5f9";

const tick = { fill: MUTED, fontSize: 12 };
const axisLine = { stroke: "#c2c2c2" };
const tooltip = {
  itemStyle: { color: INK, padding: "1px 0" },
  labelStyle: { color: MUTED, marginBottom: 2 },
  contentStyle: {
    borderRadius: 10,
    border: "1px solid #e2e8f0",
    boxShadow: "0 8px 24px rgb(15 31 30 / 0.12)",
    fontSize: 13,
  },
};
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const axisMoney = (minor: number) => compact.format(minor / 100);
const legendText = (value: string) => <span style={{ color: INK }}>{value}</span>;
const legendStyle = { fontSize: 13 };

function ChartCard({
  title,
  subtitle,
  columns,
  rows,
  children,
}: {
  title: string;
  subtitle: string;
  columns: string[];
  rows: (string | number)[][];
  children: ReactNode;
}) {
  // the first column names the row; the others hold figures
  const align = (column: number) => (column > 0 ? "num" : undefined);
  return (
    <section className="card flex min-w-0 flex-col p-4 sm:p-5">
      <h2 className="card-title">{title}</h2>
      <p className="mt-0.5 mb-4 text-sm text-slate-500">{subtitle}</p>
      <div className="mb-3 min-w-0">{children}</div>
      <details className="group mt-auto border-t border-slate-100 pt-2 text-sm">
        <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-2 font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 [&::-webkit-details-marker]:hidden">
          <Table2 className="size-4" aria-hidden />
          View as table
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="table-wrap mt-2 max-h-64 overflow-y-auto rounded-lg shadow-none">
          <table className="table tabular-nums [&_td]:px-3 [&_td]:py-2 [&_th]:sticky [&_th]:top-0 [&_th]:bg-slate-50 [&_th]:px-3 [&_th]:py-2 [&_td.num]:whitespace-nowrap max-sm:[&_td]:px-2 max-sm:[&_th]:px-2 max-sm:[&_th]:tracking-normal max-sm:[&_th]:whitespace-normal">
            <thead>
              <tr>
                {columns.map((c, n) => (
                  <th key={c} className={align(n)}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, n) => (
                    // short row names such as "Sept 26" stay on one line
                    <td
                      key={n}
                      className={align(n) ?? (String(cell).length < 12 ? "whitespace-nowrap" : undefined)}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-xl bg-slate-50 px-4 text-center text-sm text-slate-500">
    <ChartColumn className="size-6 text-slate-400" aria-hidden />
    {children}
  </div>
);

export function SalesProfitChart({ data, currency }: { data: DailySales[]; currency: string }) {
  const money = (v: number) => formatMoney(v, currency);
  return (
    <ChartCard
      title="Sales and profit"
      subtitle={`Last ${data.length} days, ${currency}`}
      columns={["Date", "Sales", "Profit"]}
      rows={data.map((d) => [d.label, money(d.sales), money(d.profit)])}
    >
      {data.some((d) => d.sales > 0) ? (
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={tick} axisLine={axisLine} tickLine={false} minTickGap={24} />
            <YAxis tickFormatter={axisMoney} tick={tick} axisLine={false} tickLine={false} width={48} />
            <Tooltip {...tooltip} formatter={(v) => money(Number(v))} />
            <Legend iconType="plainline" formatter={legendText} wrapperStyle={legendStyle} />
            <Line dataKey="sales" name="Sales" stroke={BLUE} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
            <Line dataKey="profit" name="Profit" stroke={ORANGE} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <Empty>No sales in this period yet.</Empty>
      )}
    </ChartCard>
  );
}

export function ExpiryValueChart({ data, currency }: { data: ExpiryBucket[]; currency: string }) {
  const money = (v: number) => formatMoney(v, currency);
  // all five labels always show, so on a phone each one wraps within its own column
  const [width, setWidth] = useState(0);
  // 56 = y-axis width plus the right margin
  const labelWidth = width ? (width - 56) / data.length : undefined;
  return (
    <ChartCard
      title="Stock value by time to expiry"
      subtitle={`At cost, ${currency}`}
      columns={["Expires in", "Value at cost"]}
      rows={data.map((d) => [d.label, money(d.value)])}
    >
      {data.some((d) => d.value > 0) ? (
        <ResponsiveContainer width="100%" height={240} onResize={setWidth}>
          <BarChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis
              dataKey="label"
              tick={{ ...tick, width: labelWidth }}
              height={40}
              axisLine={axisLine}
              tickLine={false}
              interval={0}
            />
            <YAxis tickFormatter={axisMoney} tick={tick} axisLine={false} tickLine={false} width={48} />
            <Tooltip {...tooltip} cursor={{ fill: HOVER }} formatter={(v) => money(Number(v))} />
            <Bar
              dataKey="value"
              name="Value"
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              fill={BLUE}
              shape={(props: React.ComponentProps<typeof Rectangle> & { payload?: ExpiryBucket }) => (
                <Rectangle {...props} fill={props.payload?.expired ? CRITICAL : BLUE} />
              )}
            >
              <LabelList
                dataKey="value"
                position="top"
                fill={INK}
                fontSize={12}
                formatter={(v) => (Number(v) ? axisMoney(Number(v)) : "")}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <Empty>No stock on the shelf yet.</Empty>
      )}
    </ChartCard>
  );
}

export function AdjustmentsChart({ data, currency }: { data: MonthlyLoss[]; currency: string }) {
  const money = (v: number) => formatMoney(v, currency);
  return (
    <ChartCard
      title="Written off vs returned"
      subtitle={`Stock removed, at cost, last ${data.length} months, ${currency}`}
      columns={["Month", "Written off", "Returned to supplier"]}
      rows={data.map((d) => [d.label, money(d.writtenOff), money(d.returned)])}
    >
      {data.some((d) => d.writtenOff > 0 || d.returned > 0) ? (
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={tick} axisLine={axisLine} tickLine={false} />
            <YAxis tickFormatter={axisMoney} tick={tick} axisLine={false} tickLine={false} width={48} />
            <Tooltip {...tooltip} cursor={{ fill: HOVER }} formatter={(v) => money(Number(v))} />
            <Legend iconType="square" formatter={legendText} wrapperStyle={legendStyle} />
            <Bar dataKey="writtenOff" name="Written off (expired or damaged)" fill={ORANGE} maxBarSize={24} radius={[4, 4, 0, 0]} />
            <Bar dataKey="returned" name="Returned to supplier" fill={BLUE} maxBarSize={24} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <Empty>Nothing written off or returned yet.</Empty>
      )}
    </ChartCard>
  );
}

export function TopSellersChart({ data, currency }: { data: TopSeller[]; currency: string }) {
  const money = (v: number) => formatMoney(v, currency);
  return (
    <ChartCard
      title="Top sellers"
      subtitle={`By sales value, last 30 days, ${currency}`}
      columns={["Medicine", "Units", "Sales"]}
      rows={data.map((d) => [d.name, d.units, money(d.revenue)])}
    >
      {data.length ? (
        <ResponsiveContainer width="100%" height={Math.max(240, data.length * 34)}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tick={tick} axisLine={axisLine} tickLine={false} width={130} interval={0} />
            <Tooltip {...tooltip} cursor={{ fill: HOVER }} formatter={(v) => money(Number(v))} />
            <Bar dataKey="revenue" name="Sales" fill={BLUE} maxBarSize={20} radius={[0, 4, 4, 0]}>
              <LabelList
                dataKey="revenue"
                position="right"
                fill={INK}
                fontSize={12}
                formatter={(v) => axisMoney(Number(v))}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <Empty>No sales in this period yet.</Empty>
      )}
    </ChartCard>
  );
}
