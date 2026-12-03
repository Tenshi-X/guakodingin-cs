import type { Platform } from "./types";

export const PRESENCE_MINUTES = 2;
export const TRAFFIC_DAYS = 7;
export const DASHBOARD_TIME_ZONE = "Asia/Jakarta";
export const TRAFFIC_CHANNELS = ["whatsapp", "instagram"] as const;

export type TrafficRow = { day: string; platform: Platform; incoming: number; outgoing: number };
export type DashboardSnapshot = { online: { id: string; name: string }[]; traffic: TrafficRow[] };
