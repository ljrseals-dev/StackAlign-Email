import { create } from "zustand";
import type { Email } from "@domain/models";

type ConnectionStatus = "online" | "degraded" | "offline" | "auth-required";

interface MailState {
  messages: Email[];
  selectedEmailId: string | null;
  connectionStatus: ConnectionStatus;
  setSelectedEmail: (id: string | null) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setMessages: (messages: Email[]) => void;
}

export const useMailStore = create<MailState>((set) => ({
  messages: [],
  selectedEmailId: null,
  connectionStatus: navigator.onLine ? "degraded" : "offline",
  setSelectedEmail: (id) => set({ selectedEmailId: id }),
  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setMessages: (messages) => set({ messages })
}));
