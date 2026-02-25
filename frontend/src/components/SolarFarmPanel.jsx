import { Sun, Battery, Thermometer, Wind, Cloud, Zap, TrendingUp } from 'lucide-react';

function ProgressBar({ value, max = 100, color = 'bg-yellow-400' }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="w-full bg-gray-700 rounded-full h-2.5">
      <div
        className={`${color} h-2.5 rounded-full transition-all duration-700`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function StatRow({ icon, label, value, unit }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-yellow-900/30 last:border-0">
      <div className="flex items-center gap-2 text-yellow-300/70 text-sm">
        {icon}
        <span>{label}</span>
      </div>
      <div className="text-white font-mono font-semibold text-sm">
        {value} <span className="text-yellow-400/60 text-xs">{unit}</span>
      </div>
    </div>
  );
}

export default function SolarFarmPanel({ solarFarm }) {
  if (!solarFarm) return null;

  const {
    current_output_mw = 0,
    capacity_mw = 850,
    soc_percent = 50,
    panel_angle = 0,
    optimal_angle = 0,
    inverter_throttle = 100,
    panel_efficiency = 1,
    irradiance_wm2 = 0,
    cloud_cover_pct = 0,
    ambient_temp_c = 30,
    battery_temperature = 25,
    total_generated_mwh = 0,
    total_curtailed_mwh = 0,
  } = solarFarm;

  const outputPct = ((current_output_mw / capacity_mw) * 100).toFixed(1);
  const isGenerating = current_output_mw > 1;

  return (
    <div className="bg-gradient-to-b from-yellow-900/40 to-yellow-950/60 border border-yellow-700/40 rounded-xl p-4 h-full flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className={`p-2 rounded-lg ${isGenerating ? 'bg-yellow-400/20 animate-pulse' : 'bg-gray-700/50'}`}>
            <Sun size={22} className={isGenerating ? 'text-yellow-300' : 'text-gray-500'} />
          </div>
          <div>
            <h2 className="text-white font-bold text-sm">Solar Farm</h2>
            <p className="text-yellow-400/60 text-xs">Ramanathapuram, TN</p>
          </div>
        </div>
        <div className={`text-xs px-2 py-1 rounded-full font-medium ${
          isGenerating ? 'bg-yellow-400/20 text-yellow-300' : 'bg-gray-700 text-gray-400'
        }`}>
          {isGenerating ? 'GENERATING' : 'STANDBY'}
        </div>
      </div>

      {/* Big output number */}
      <div className="text-center py-2">
        <div className="text-5xl font-bold text-yellow-300 font-mono tabular-nums">
          {current_output_mw.toFixed(0)}
        </div>
        <div className="text-yellow-500 text-sm mt-1">MW output  /  {capacity_mw} MW capacity</div>
        <ProgressBar value={current_output_mw} max={capacity_mw} color="bg-yellow-400" />
        <div className="text-yellow-400/60 text-xs mt-1">{outputPct}% capacity utilisation</div>
      </div>

      {/* Battery */}
      <div className="bg-black/20 rounded-lg p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-green-400 text-sm font-medium">
            <Battery size={16} />
            <span>Farm Battery</span>
          </div>
          <span className="text-white font-mono font-bold">{soc_percent.toFixed(1)}%</span>
        </div>
        <ProgressBar
          value={soc_percent}
          max={100}
          color={soc_percent > 60 ? 'bg-green-400' : soc_percent > 30 ? 'bg-yellow-400' : 'bg-red-400'}
        />
        <div className="text-gray-400 text-xs mt-1.5">
          Temp: {battery_temperature.toFixed(1)}°C
        </div>
      </div>

      {/* Stats grid */}
      <div className="flex-1 bg-black/20 rounded-lg p-3">
        <StatRow
          icon={<Zap size={13} />}
          label="Panel angle"
          value={panel_angle.toFixed(1)}
          unit={`° / ${optimal_angle.toFixed(1)}° optimal`}
        />
        <StatRow
          icon={<Zap size={13} />}
          label="Inverter throttle"
          value={inverter_throttle.toFixed(0)}
          unit="%"
        />
        <StatRow
          icon={<Sun size={13} />}
          label="Irradiance"
          value={irradiance_wm2.toFixed(0)}
          unit="W/m²"
        />
        <StatRow
          icon={<Cloud size={13} />}
          label="Cloud cover"
          value={cloud_cover_pct.toFixed(0)}
          unit="%"
        />
        <StatRow
          icon={<Thermometer size={13} />}
          label="Ambient temp"
          value={ambient_temp_c.toFixed(1)}
          unit="°C"
        />
        <StatRow
          icon={<Wind size={13} />}
          label="Panel efficiency"
          value={(panel_efficiency * 100).toFixed(2)}
          unit="%"
        />
      </div>

      {/* Today's stats */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-green-900/30 border border-green-700/30 rounded-lg p-2 text-center">
          <TrendingUp size={14} className="text-green-400 mx-auto mb-1" />
          <div className="text-green-300 font-mono font-bold text-sm">
            {total_generated_mwh.toFixed(0)}
          </div>
          <div className="text-green-500 text-xs">MWh generated</div>
        </div>
        <div className="bg-red-900/30 border border-red-700/30 rounded-lg p-2 text-center">
          <Zap size={14} className="text-red-400 mx-auto mb-1" />
          <div className="text-red-300 font-mono font-bold text-sm">
            {total_curtailed_mwh.toFixed(0)}
          </div>
          <div className="text-red-500 text-xs">MWh curtailed</div>
        </div>
      </div>
    </div>
  );
}
