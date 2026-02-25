import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';

function formatHour(h) {
  if (h == null) return '';
  const hour = Math.floor(h % 24);
  const min  = Math.round((h % 1) * 60);
  return `${String(hour).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-gray-900 border border-gray-600 rounded-lg p-3 text-xs shadow-xl">
      <p className="text-gray-400 mb-2 font-mono">{formatHour(label)}</p>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex justify-between gap-4 py-0.5">
          <span style={{ color: p.color }}>{p.name}</span>
          <span className="font-mono text-white font-semibold">
            {typeof p.value === 'number' ? p.value.toFixed(1) : p.value}
            <span className="text-gray-500 ml-1">{p.unit}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function TimelineChart({ history = [] }) {
  // Build chart data — thin to at most 200 points for smooth rendering
  const step = Math.max(1, Math.floor(history.length / 200));
  const data  = history
    .filter((_, i) => i % step === 0)
    .map((s) => ({
      hour:         s.simulation_hour,
      solar_mw:     s.solar_farm?.current_output_mw  ?? 0,
      battery_soc:  s.solar_farm?.soc_percent          ?? 0,
      grid_load:    s.grid?.current_load_mw             ?? 0,
      frequency:    s.grid?.frequency_hz                ?? 50,
      curtail_mw:   s.grid?.active_curtailment_mw       ?? 0,
      irradiance:   s.weather?.irradiance_wm2           ?? 0,
      curtail_prob: (s.predictions?.curtailment_prob    ?? 0) * 100,
    }));

  const isEmpty = data.length === 0;

  return (
    <div className="bg-gray-900/80 border border-gray-700/50 rounded-xl p-4">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-white font-bold text-sm">System Timeline</h2>
        <span className="text-gray-500 text-xs">{data.length} data points</span>
      </div>

      {isEmpty ? (
        <div className="h-48 flex items-center justify-center text-gray-600 text-sm">
          <div className="text-center">
            <div className="text-3xl mb-2">📈</div>
            <p>Start the simulation to see live chart data</p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Chart 1: Power */}
          <div>
            <p className="text-gray-500 text-xs mb-1 ml-1">Power (MW)</p>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis
                  dataKey="hour"
                  tickFormatter={formatHour}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: 11, color: '#9ca3af' }}
                  iconType="circle"
                  iconSize={8}
                />
                <Line
                  type="monotone"
                  dataKey="solar_mw"
                  name="Solar"
                  stroke="#facc15"
                  strokeWidth={2}
                  dot={false}
                  unit=" MW"
                />
                <Line
                  type="monotone"
                  dataKey="grid_load"
                  name="Grid Load"
                  stroke="#60a5fa"
                  strokeWidth={1.5}
                  dot={false}
                  unit=" MW"
                  strokeDasharray="4 2"
                />
                <Line
                  type="monotone"
                  dataKey="curtail_mw"
                  name="Curtailed"
                  stroke="#f87171"
                  strokeWidth={1.5}
                  dot={false}
                  unit=" MW"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Chart 2: Battery + Frequency */}
          <div>
            <p className="text-gray-500 text-xs mb-1 ml-1">Battery SoC (%) &amp; Frequency (Hz)</p>
            <ResponsiveContainer width="100%" height={120}>
              <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis
                  dataKey="hour"
                  tickFormatter={formatHour}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  yAxisId="soc"
                  domain={[0, 100]}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <YAxis
                  yAxisId="freq"
                  orientation="right"
                  domain={[49.8, 50.2]}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                  tickFormatter={(v) => v.toFixed(2)}
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: 11, color: '#9ca3af' }}
                  iconType="circle"
                  iconSize={8}
                />
                <ReferenceLine yAxisId="freq" y={50.0} stroke="#4b5563" strokeDasharray="3 3" />
                <Line
                  yAxisId="soc"
                  type="monotone"
                  dataKey="battery_soc"
                  name="Battery SoC"
                  stroke="#4ade80"
                  strokeWidth={2}
                  dot={false}
                  unit="%"
                />
                <Line
                  yAxisId="freq"
                  type="monotone"
                  dataKey="frequency"
                  name="Freq"
                  stroke="#a78bfa"
                  strokeWidth={1.5}
                  dot={false}
                  unit=" Hz"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Chart 3: Curtailment probability */}
          <div>
            <p className="text-gray-500 text-xs mb-1 ml-1">Curtailment Risk (%)</p>
            <ResponsiveContainer width="100%" height={90}>
              <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis
                  dataKey="hour"
                  tickFormatter={formatHour}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: '#6b7280', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip content={<CustomTooltip />} />
                <ReferenceLine y={70} stroke="#f87171" strokeDasharray="3 3" label={{ value: 'High Risk', fill: '#f87171', fontSize: 10 }} />
                <Line
                  type="monotone"
                  dataKey="curtail_prob"
                  name="Curtailment Risk"
                  stroke="#e879f9"
                  strokeWidth={2}
                  dot={false}
                  unit="%"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
