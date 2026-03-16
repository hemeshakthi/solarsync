import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { Toaster } from 'react-hot-toast';
import { SimulationProvider } from '../../context/SimulationContext';

export default function AppLayout() {
  return (
    <SimulationProvider>
      <div className="flex flex-col h-screen bg-gray-950 text-white overflow-hidden">
        <Topbar />
        <div className="flex flex-1 overflow-hidden">
          <Sidebar />
          <main className="flex-1 overflow-y-auto">
            <Outlet />
          </main>
        </div>
      </div>
      <Toaster
        position="top-right"
        toastOptions={{
          style: { background: '#1f2937', color: '#f9fafb', border: '1px solid #374151', fontSize: '13px' },
        }}
      />
    </SimulationProvider>
  );
}
