import { useState } from 'react';
import { Sun, Sliders, Battery, Zap, TrendingUp, Wind, Cloud, Thermometer, Lock } from 'lucide-react';
import { useSimulation }      from '../context/SimulationContext';
import { useSimulationStore } from '../store/simulationStore';
import { useAuditStore }      from '../store/auditStore';
import { useAuthStore }       from '../store/authStore';
import ActionCenter           from '../components/ActionCenter';
import TiltPanelModal         from '../components/modals/TiltPanelModal';
import BatteryControlModal    from '../components/modals/BatteryControlModal';
import NotifyFactoriesModal   from '../components/modals/NotifyFactoriesModal';
import PublishOfferModal      from '../components/modals/PublishOfferModal';
import toast from 'react-hot-toast';

function ProgressBar({ value, max = 100, color = 'bg-yellow-400' }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="w-full bg-gray-700 rounded-full h-2.5">
      <div className={`${color} h-2.5 rounded-full transition-all duration-700`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function MetricCard({ label, value, unit, icon, color = 'text-white', bg = 'bg-gray-800/50' }) {
  return (
    <div className={`${bg} border border-gray-700/40 rounded-xl p-4 flex flex-col gap-2`}>
      <div className="flex items-center gap-2 text-gray-500 text-xs">{icon}<span>{label}</span></div>
      <div className={`text-2xl font-bold font-mono ${color}`}>
        {value}<span className="text-sm font-normal text-gray-500 ml-1">{unit}</span>
      </div>
    </div>
  );
}

export default function SolarPlant() {
  const role = useAuthStore((s) => s.role);

  // Role restriction
  if (role === 'Factory Manager') {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4">
        <div className="p-4 bg-red-900/20 border border-red-700/30 rounded-2xl">
          <Lock size={32} className="text-red-400 mx-auto" />
        </div>
        <h2 className="text-white font-bold text-lg">Access Restricted</h2>
        <p className="text-gray-500 text-sm text-center max-w-sm">
          The Solar Plant control page is available to <span className="text-yellow-400">Solar Operators</span> only.
          Contact your administrator to request access.
        </p>
        <div className="text-xs text-gray-600 bg-gray-800/50 border border-gray-700/30 rounded-lg px-3 py-2">
          Your role: <span className="text-blue-400">{role}</span>
        </div>
      </div>
    );
  }

  return <SolarPlantContent />;
}

function SolarPlantContent() {
  const { solarFarm, factories, grid, predictions }    = useSimulation();
  const { panelTiltOverride, batteryMode, setPanelTilt, resetPanelTilt, setBatteryMode, notifyFactory, publishOffer } = useSimulationStore();
  const addLog = useAuditStore((s) => s.addLog);

  const [tiltOpen,    setTiltOpen]    = useState(false);
  const [batteryOpen, setBatteryOpen] = useState(false);
  const [notifyOpen,  setNotifyOpen]  = useState(false);
  const [offerOpen,   setOfferOpen]   = useState(false);

  const sf = solarFarm ?? {};
  const {
    current_output_mw   = 0,
    capacity_mw         = 850,
    soc_percent         = 50,
    panel_angle         = 0,
    optimal_angle       = 0,
    inverter_throttle   = 100,
    panel_efficiency    = 1,
    irradiance_wm2      = 0,
    cloud_cover_pct     = 0,
    ambient_temp_c      = 30,
    battery_temperature = 25,
    total_generated_mwh = 0,
    total_curtailed_mwh = 0,
  } = sf;

  const effectiveAngle = panelTiltOverride ?? panel_angle;
  const outputPct      = capacity_mw > 0 ? (current_output_mw / capacity_mw) * 100 : 0;

  const handleTiltSave = (angle) => {
    setPanelTilt(angle);
    addLog('Panel Tilt Override', { angle: `${angle}°`, optimal: `${optimal_angle.toFixed(1)}°` });
    toast.success(`✓ Panels tilted to ${angle}°`);
    setTiltOpen(false);
  };

  const handleBatterySave = (mode) => {
    setBatteryMode(mode);
    addLog('Battery Mode Change', { mode, soc: `${soc_percent.toFixed(1)}%` });
    toast.success(`✓ Battery mode: ${mode}`);
    setBatteryOpen(false);
  };

  const handleNotifySend = (factoryName, message) => {
    notifyFactory(factoryName);
    addLog('Factory Notification Sent', { factory: factoryName });
    toast.success(`✓ Notified ${factoryName}`);
    setNotifyOpen(false);
  };

  const handleOfferPublish = (offer) => {
    publishOffer(offer);
    addLog('Marketplace Offer Published', { type: offer.type, quantity: `${offer.quantity_mw} MW` });
    toast.success('✓ Offer published');
    setOfferOpen(false);
  };

  const handleResetTilt = () => {
    resetPanelTilt();
    addLog('Panel Tilt Reset', { note: 'Returned to auto-tracking' });
    toast.success('Panel tilt reset to auto');
  };

  return (
    <div className="max-w-6xl">
      {/* ⚡ AI Action Center */}
      <div className="p-4 pb-0">
        <ActionCenter
          curtailmentProb={predictions?.curtailment_prob ?? 0}
          congestionPct={grid?.congestion_level_pct ?? 0}
          panelAngle={effectiveAngle}
          optimalAngle={optimal_angle}
          factories={factories}
          onTiltPanels={() => setTiltOpen(true)}
          onChargeBattery={() => setBatteryOpen(true)}
          onNotifyFactories={() => setNotifyOpen(true)}
          onPublishOffer={() => setOfferOpen(true)}
        />
      </div>

      <div className="p-4">
        {/* Page header */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-white font-bold text-lg flex items-center gap-2">
              <Sun size={20} className="text-yellow-400" /> Solar Plant Control
            </h1>
            <p className="text-gray-500 text-xs mt-0.5">Ramanathapuram, Tamil Nadu — 850 MW facility</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setTiltOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-yellow-400/10 text-yellow-300 border border-yellow-500/30 rounded-lg hover:bg-yellow-400/20 transition-all">
              <Sliders size={13} /> Adjust Tilt
            </button>
            <button onClick={() => setBatteryOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-green-400/10 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-400/20 transition-all">
              <Battery size={13} /> Battery Mode
            </button>
            <button onClick={() => setNotifyOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-purple-400/10 text-purple-300 border border-purple-500/30 rounded-lg hover:bg-purple-400/20 transition-all">
              Notify
            </button>
            <button onClick={() => setOfferOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-400/10 text-blue-300 border border-blue-500/30 rounded-lg hover:bg-blue-400/20 transition-all">
              Publish Offer
            </button>
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <MetricCard label="Current Output" value={current_output_mw.toFixed(0)} unit="MW"
            icon={<Zap size={13} />} color="text-yellow-300" bg="bg-yellow-900/20" />
          <MetricCard label="Capacity Used" value={outputPct.toFixed(1)} unit="%"
            icon={<TrendingUp size={13} />} color={outputPct > 80 ? 'text-green-400' : 'text-yellow-300'} />
          <MetricCard label="Battery SoC" value={soc_percent.toFixed(1)} unit="%"
            icon={<Battery size={13} />}
            color={soc_percent > 60 ? 'text-green-400' : soc_percent > 30 ? 'text-yellow-400' : 'text-red-400'} />
          <MetricCard label="Irradiance" value={irradiance_wm2.toFixed(0)} unit="W/m²"
            icon={<Sun size={13} />} color="text-orange-300" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Panel configuration */}
          <div className="bg-gray-900/60 border border-gray-700/40 rounded-xl p-4">
            <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
              <Sliders size={15} className="text-yellow-400" /> Panel Configuration
            </h2>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs text-gray-400 mb-1">
                  <span>Tilt Angle {panelTiltOverride != null
                    ? <span className="text-yellow-400 ml-1">(manual override)</span>
                    : <span className="text-gray-600 ml-1">(auto-tracking)</span>}</span>
                  <span className="text-white font-mono">{effectiveAngle.toFixed(1)}° / {optimal_angle.toFixed(1)}° opt</span>
                </div>
                <ProgressBar value={effectiveAngle} max={90} color="bg-yellow-400" />
              </div>
              <div>
                <div className="flex justify-between text-xs text-gray-400 mb-1">
                  <span>Inverter Throttle</span>
                  <span className="text-white font-mono">{inverter_throttle.toFixed(0)}%</span>
                </div>
                <ProgressBar value={inverter_throttle} max={100} color={inverter_throttle < 80 ? 'bg-orange-400' : 'bg-green-400'} />
              </div>
              <div>
                <div className="flex justify-between text-xs text-gray-400 mb-1">
                  <span>Panel Efficiency</span>
                  <span className="text-white font-mono">{(panel_efficiency * 100).toFixed(2)}%</span>
                </div>
                <ProgressBar value={panel_efficiency * 100} max={100} color="bg-blue-400" />
              </div>
              {panelTiltOverride != null && (
                <button onClick={handleResetTilt}
                  className="text-xs text-gray-500 hover:text-yellow-400 transition-colors underline">
                  Reset to auto-tracking
                </button>
              )}
            </div>
          </div>

          {/* Battery */}
          <div className="bg-gray-900/60 border border-gray-700/40 rounded-xl p-4">
            <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
              <Battery size={15} className="text-green-400" /> Battery Storage
            </h2>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs text-gray-400 mb-1">
                  <span>State of Charge</span>
                  <span className="font-mono text-white">{soc_percent.toFixed(1)}%</span>
                </div>
                <ProgressBar value={soc_percent} max={100}
                  color={soc_percent > 60 ? 'bg-green-400' : soc_percent > 30 ? 'bg-yellow-400' : 'bg-red-400'} />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">Battery temperature</span>
                <span className="font-mono text-white">{battery_temperature.toFixed(1)} °C</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">Control mode</span>
                <span className={`font-mono px-2 py-0.5 rounded-full text-xs ${
                  batteryMode === 'charge'    ? 'bg-blue-400/20 text-blue-300' :
                  batteryMode === 'discharge' ? 'bg-orange-400/20 text-orange-300' :
                  batteryMode === 'hold'      ? 'bg-gray-400/20 text-gray-300' :
                                               'bg-green-400/20 text-green-300'
                }`}>{batteryMode.toUpperCase()}</span>
              </div>
              <button onClick={() => setBatteryOpen(true)}
                className="w-full text-xs py-1.5 bg-green-400/10 text-green-300 border border-green-500/30 rounded-lg hover:bg-green-400/20 transition-all">
                Change Battery Mode
              </button>
            </div>
          </div>

          {/* Environmental conditions */}
          <div className="bg-gray-900/60 border border-gray-700/40 rounded-xl p-4">
            <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
              <Cloud size={15} className="text-sky-400" /> Environmental Conditions
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Cloud Cover',  value: `${cloud_cover_pct.toFixed(0)}%`,              icon: <Cloud size={13} />,       color: cloud_cover_pct > 60 ? 'text-orange-400' : 'text-white' },
                { label: 'Ambient Temp', value: `${ambient_temp_c.toFixed(1)} °C`,             icon: <Thermometer size={13} />, color: 'text-white' },
                { label: 'Wind Speed',   value: `${(sf.wind_speed_kmh ?? 0).toFixed(0)} km/h`, icon: <Wind size={13} />,        color: 'text-white' },
                { label: 'Sun Angle',    value: `${(sf.sun_angle_deg ?? 0).toFixed(1)}°`,      icon: <Sun size={13} />,         color: 'text-yellow-300' },
              ].map((item) => (
                <div key={item.label} className="bg-gray-800/50 rounded-lg p-3">
                  <div className="flex items-center gap-1.5 text-gray-500 text-xs mb-1">{item.icon}{item.label}</div>
                  <div className={`font-mono font-bold text-sm ${item.color}`}>{item.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Today's production */}
          <div className="bg-gray-900/60 border border-gray-700/40 rounded-xl p-4">
            <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
              <TrendingUp size={15} className="text-green-400" /> Today's Production
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-green-900/30 border border-green-700/30 rounded-xl p-4 text-center">
                <TrendingUp size={18} className="text-green-400 mx-auto mb-2" />
                <div className="text-green-300 font-mono font-bold text-xl">{total_generated_mwh.toFixed(0)}</div>
                <div className="text-green-500 text-xs mt-1">MWh generated</div>
              </div>
              <div className="bg-red-900/30 border border-red-700/30 rounded-xl p-4 text-center">
                <Zap size={18} className="text-red-400 mx-auto mb-2" />
                <div className="text-red-300 font-mono font-bold text-xl">{total_curtailed_mwh.toFixed(0)}</div>
                <div className="text-red-500 text-xs mt-1">MWh curtailed</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <TiltPanelModal
        open={tiltOpen}
        onClose={() => setTiltOpen(false)}
        currentAngle={effectiveAngle}
        optimalAngle={optimal_angle}
        onSave={handleTiltSave}
      />
      <BatteryControlModal
        open={batteryOpen}
        onClose={() => setBatteryOpen(false)}
        currentMode={batteryMode}
        soc={soc_percent}
        onSave={handleBatterySave}
      />
      <NotifyFactoriesModal
        open={notifyOpen}
        factory={null}
        onClose={() => setNotifyOpen(false)}
        onSend={handleNotifySend}
      />
      <PublishOfferModal
        open={offerOpen}
        onClose={() => setOfferOpen(false)}
        onPublish={handleOfferPublish}
        currentOutput={current_output_mw}
      />
    </div>
  );
}
