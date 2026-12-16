import { create } from "zustand";
import type { RoleSummary } from "@xyzw/contracts";

interface WorkspaceStore {
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  activeRole: Pick<
    RoleSummary,
    "id" | "name" | "server" | "connectionState"
  > | null;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setActiveRole: (
    role: Pick<RoleSummary, "id" | "name" | "server" | "connectionState"> | null
  ) => void;
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  activeRole: null,
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  setActiveRole: (activeRole) => set({ activeRole }),
}));
