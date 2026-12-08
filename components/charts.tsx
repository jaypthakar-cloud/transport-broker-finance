"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const AXIS = { fontSize: 11, fill: "#64748b" } as const;

export function FuelTrendChart({
  data,
}: {
  data: Array<{ label: string; expectedLitres: number; actualLitres: number }>;
}) {
  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">No computed periods yet.</p>;
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} unit=" L" width={56} />
          <Tooltip
            formatter={(value: number, name: string) => [`${value} L`, name === "expectedLitres" ? "Expected" : "Actual"]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e2e8f0" }}
          />
          <Legend
            wrapperStyle={{ fontSize: 11 }}
            formatter={(value) => (value === "expectedLitres" ? "Expected (distance ÷ mileage)" : "Actual (tank levels)")}
          />
          <Bar dataKey="expectedLitres" fill="#93c5fd" radius={[3, 3, 0, 0]} />
          <Bar dataKey="actualLitres" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function VarianceChart({
  data,
}: {
  data: Array<{ label: string; varianceLitres: number | null }>;
}) {
  const rows = data.filter((d) => d.varianceLitres !== null).slice(0, 10);
  if (rows.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">No variance to show yet.</p>;
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} unit=" L" />
          <YAxis type="category" dataKey="label" tick={AXIS} tickLine={false} axisLine={false} width={92} />
          <Tooltip
            formatter={(value: number) => [`${value > 0 ? "+" : ""}${value} L`, "Variance vs expected"]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e2e8f0" }}
          />
          <ReferenceLine x={0} stroke="#94a3b8" />
          <Bar dataKey="varianceLitres" radius={[0, 3, 3, 0]}>
            {rows.map((row, index) => (
              <Cell key={index} fill={(row.varianceLitres ?? 0) > 0 ? "#dc2626" : "#059669"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DistanceTrendChart({ data }: { data: Array<{ label: string; distanceKm: number }> }) {
  if (data.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">No distance recorded yet.</p>;
  }

  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} unit=" km" width={60} />
          <Tooltip
            formatter={(value: number) => [`${value} km`, "Distance"]}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e2e8f0" }}
          />
          <Line
            type="monotone"
            dataKey="distanceKm"
            stroke="#0f766e"
            strokeWidth={2}
            dot={{ r: 2 }}
            activeDot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
