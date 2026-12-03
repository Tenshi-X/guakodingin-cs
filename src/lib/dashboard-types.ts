import type { Platform } from "./types";

export const PRESENCE_MINUTES = 2;
export const TRAFFIC_DAYS = 7;
export const TRAFFIC_PERIODS = [7, 14, 30] as const;
export const DASHBOARD_TIME_ZONE = "Asia/Jakarta";
export const TRAFFIC_CHANNELS = ["whatsapp", "instagram"] as const;

export type TrafficPeriod = typeof TRAFFIC_PERIODS[number];
export type TrafficChannel = "all" | Platform;
export type TrafficTotals = { incoming: number; outgoing: number; failed: number };
export type TrafficRow = TrafficTotals & { day: string; platform: Platform };
export type ChannelTraffic = TrafficTotals & { platform: Platform; conversations: number };
export type QueueRow = { platform: Platform; open: number; pending: number; closed: number; unassigned: number; unread: number };
export type DashboardAgent = { id: string; name: string; online: boolean; replies: number; assigned: number };
export type DashboardSnapshot = { traffic: TrafficRow[]; channels: ChannelTraffic[]; queue: QueueRow[]; agents: DashboardAgent[] };
