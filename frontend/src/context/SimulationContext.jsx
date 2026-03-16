import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';

const API         = 'http://localhost:8000';
const WS_URL      = 'ws://localhost:8000/ws';
const MAX_HISTORY = 200;

const SimulationContext = createContext(null);

export function SimulationProvider({ children }) {
  const [state,         setState]         = useState(null);
  const [history,       setHistory]       = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [wsConnected,   setWsConnected]   = useState(false);
  const [simRunning,    setSimRunning]    = useState(false);
  const [error,         setError]         = useState(null);

  const wsRef       = useRef(null);
  const reconnTimer = useRef(null);

  const connectWs = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    try {
      const ws = new WebSocket(WS_URL);
      ws.onopen = () => {
        setWsConnected(true);
        setError(null);
        clearTimeout(reconnTimer.current);
      };
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          setState(data);
          setSimRunning(data.running ?? false);
          setHistory((prev) => {
            const next = [...prev, data];
            return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
          });
        } catch { /* ignore malformed frame */ }
      };
      ws.onclose = () => {
        setWsConnected(false);
        reconnTimer.current = setTimeout(connectWs, 3000);
      };
      ws.onerror = () => {
        setError('Cannot reach backend. Run: uvicorn backend.app.api.main:app --reload --port 8000');
        ws.close();
      };
      wsRef.current = ws;
    } catch {
      setError('WebSocket connection failed.');
      reconnTimer.current = setTimeout(connectWs, 3000);
    }
  }, []);

  useEffect(() => {
    connectWs();
    return () => {
      clearTimeout(reconnTimer.current);
      wsRef.current?.close();
    };
  }, [connectWs]);

  useEffect(() => {
    const poll = async () => {
      try {
        const { data } = await axios.get(`${API}/api/notifications`);
        setNotifications(data.notifications ?? []);
      } catch { /* backend offline */ }
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, []);

  const apiPost = useCallback(async (path) => {
    try { await axios.post(`${API}${path}`); }
    catch { setError(`API call failed: POST ${path}`); }
  }, []);

  const handleStart = useCallback(() => { apiPost('/api/start');  setSimRunning(true);  }, [apiPost]);
  const handlePause = useCallback(() => { apiPost('/api/pause');  setSimRunning(false); }, [apiPost]);
  const handleReset = useCallback(() => {
    apiPost('/api/reset');
    setHistory([]);
    setNotifications([]);
    setSimRunning(false);
  }, [apiPost]);

  const value = {
    state, history, notifications,
    wsConnected, simRunning, error,
    setError,
    handleStart, handlePause, handleReset,
    // Derived
    solarFarm:  state?.solar_farm ?? null,
    factories:  state?.factories  ?? [],
    grid:       state?.grid       ?? null,
    weather:    state?.weather    ?? null,
    predictions:state?.predictions ?? null,
    simHour:    state?.simulation_hour ?? 6,
  };

  return (
    <SimulationContext.Provider value={value}>
      {children}
    </SimulationContext.Provider>
  );
}

export function useSimulation() {
  const ctx = useContext(SimulationContext);
  if (!ctx) throw new Error('useSimulation must be used within SimulationProvider');
  return ctx;
}
