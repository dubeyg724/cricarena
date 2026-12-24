"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const SCHEMA_DOMAIN_DATA = [
  { domain: "Identity & RBAC", tables: 6 },
  { domain: "Tournaments", tables: 3 },
  { domain: "Players & Reg", tables: 3 },
  { domain: "Teams & Squads", tables: 3 },
  { domain: "Auction & Purse", tables: 7 },
  { domain: "Match Scoring", tables: 8 },
  { domain: "Stats & Points", tables: 6 },
];

export function SchemaCoverageChart() {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={SCHEMA_DOMAIN_DATA} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="domain"
            tick={{ fill: "#475569", fontSize: 11 }}
            axisLine={{ stroke: "#cbd5e1" }}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "#475569", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#0a1628",
              borderColor: "#1b345c",
              borderRadius: "8px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            cursor={{ fill: "#ecfdf5" }}
          />
          <Bar dataKey="tables" name="Verified Tables" fill="#10b981" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
