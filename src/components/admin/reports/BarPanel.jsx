import React from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Panel } from "@/components/admin/kit";

// A bar chart in a panel, with its numbers one tap away as a table (Reports:
// Fleet analysis and the Master report).
// One data colour for every single-series chart: the measure is named by the
// title, so colour carries no identity here.
const DATA = "hsl(var(--info))";
const TICK = { fontSize: 12, fill: "hsl(var(--muted-foreground))" };

// format(value): how a value reads in the tooltip and table (money, say);
// otherwise the value and its unit.
// xInterval: which labels along the bottom to show (0: all; "preserveStartEnd"
// for a run of days, so they don't overlap).
export default function BarPanel({ title, description, data, x, y, unit = "", domain, empty, format, xInterval = 0 }) {
  const show = (v) => (format ? format(v) : `${v}${unit}`);
  const tip = { background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 10, fontSize: 12, color: "hsl(var(--popover-foreground))" };
  return (
    <Panel title={title} description={description}>
      {data.length === 0 ? (
        <p className="py-10 text-center text-body-sm text-muted-foreground">{empty || "No data yet."}</p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barCategoryGap="30%">
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey={x} tick={TICK} axisLine={{ stroke: "hsl(var(--border))" }} tickLine={false} interval={xInterval} minTickGap={8} />
              <YAxis tick={TICK} axisLine={false} tickLine={false} allowDecimals={false} domain={domain} />
              <Tooltip contentStyle={tip} cursor={{ fill: "hsl(var(--accent))", opacity: 0.5 }} formatter={(v) => [show(v), title]} />
              <Bar dataKey={y} fill={DATA} radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
          <details className="mt-2 text-body-sm">
            <summary className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground">Show as table</summary>
            <table className="mt-2 w-full">
              <tbody>
                {data.map((d) => (
                  <tr key={d[x]} className="border-t border-border">
                    <th scope="row" className="py-1.5 text-left font-normal">{d[x]}</th>
                    <td className="py-1.5 text-right tabular-nums">{show(d[y])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </Panel>
  );
}

