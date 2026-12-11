import { create } from "zustand";
import { clearPlatformTokens } from "./platform-api";
import type { PlatformAdminSummary } from "./platform-types";

interface PlatformAuthState {
  admin: PlatformAdminSummary | null;
  isAuthenticated: boolean;
  hydrated: boolean;
  setSession: (admin: PlatformAdminSummary) => void;
  logout: () => void;
  setHydrated: (hydrated: boolean) => void;
}

export const usePlatformAuthStore = create<PlatformAuthState>((set) => ({
  admin: null,
  isAuthenticated: false,
  hydrated: false,
  setSession: (admin) =>
    set({
      admin,
      isAuthenticated: true,
      hydrated: true,
    }),
  logout: () => {
    clearPlatformTokens();
    set({
      admin: null,
      isAuthenticated: false,
      hydrated: true,
    });
  },
  setHydrated: (hydrated) => set({ hydrated }),
}));
