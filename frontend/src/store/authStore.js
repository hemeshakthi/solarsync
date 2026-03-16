import { create } from 'zustand';

export const useAuthStore = create((set) => ({
  user: null,
  role: null,
  isAuthenticated: false,

  login: (email, role) => {
    const user = { email, role };
    localStorage.setItem('solarSync_user', JSON.stringify(user));
    set({ user, role, isAuthenticated: true });
  },

  logout: () => {
    localStorage.removeItem('solarSync_user');
    set({ user: null, role: null, isAuthenticated: false });
  },

  checkAuth: () => {
    const stored = localStorage.getItem('solarSync_user');
    if (stored) {
      try {
        const user = JSON.parse(stored);
        set({ user, role: user.role, isAuthenticated: true });
      } catch {
        localStorage.removeItem('solarSync_user');
      }
    }
  },
}));
