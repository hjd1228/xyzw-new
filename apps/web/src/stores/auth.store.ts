import { create } from "zustand";
import type { AuthUser, MfaMethod } from "@xyzw/contracts";
import { clearGameOperationPendingStore } from "@/features/game/gameOperations";

export interface PendingMfaChallenge {
  mfaChallengeToken: string;
  methods: MfaMethod[];
  expiresAt: string;
  identifier: string;
}

interface AuthStore {
  user: AuthUser | null;
  pendingMfa: PendingMfaChallenge | null;
  setUser: (user: AuthUser | null) => void;
  setPendingMfa: (challenge: PendingMfaChallenge | null) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  pendingMfa: null,
  setUser: (user) => set({ user, pendingMfa: null }),
  setPendingMfa: (pendingMfa) => set({ pendingMfa }),
  clearSession: () => {
    clearGameOperationPendingStore();
    set({ user: null, pendingMfa: null });
  },
}));
