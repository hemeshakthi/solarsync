import { create } from 'zustand';

// Frontend-only UI simulation state (battery control overrides, panel tilt, etc.)
export const useSimulationStore = create((set, get) => ({
  // Manual overrides (frontend-only display state)
  panelTiltOverride: null,       // null = auto, number = manual degrees
  batteryMode: 'auto',           // 'auto' | 'charge' | 'discharge' | 'hold'
  factoryNotified: {},           // { factoryName: true }
  marketplaceOffers: [],         // published offers

  setPanelTilt: (angle) => set({ panelTiltOverride: angle }),
  resetPanelTilt: () => set({ panelTiltOverride: null }),

  setBatteryMode: (mode) => set({ batteryMode: mode }),

  notifyFactory: (name) =>
    set((state) => ({ factoryNotified: { ...state.factoryNotified, [name]: true } })),

  clearFactoryNotifications: () => set({ factoryNotified: {} }),

  publishOffer: (offer) =>
    set((state) => ({
      marketplaceOffers: [
        { ...offer, id: Date.now(), status: 'active', postedAt: new Date().toISOString() },
        ...state.marketplaceOffers,
      ],
    })),

  closeOffer: (id) =>
    set((state) => ({
      marketplaceOffers: state.marketplaceOffers.map((o) =>
        o.id === id ? { ...o, status: 'closed' } : o
      ),
    })),
}));
