import { db } from "./db";
import { DASHBOARD_TIME_ZONE, PRESENCE_MINUTES, TRAFFIC_DAYS, type DashboardSnapshot } from "./dashboard-types";

export async function getDashboard(): Promise<DashboardSnapshot> {
  const sql = db();
  const [online, traffic] = await Promise.all([
    sql`SELECT u.id, u.name FROM app_users u WHERE EXISTS (
      SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()
        AND s.last_seen_at > now() - ${PRESENCE_MINUTES}::integer * interval '1 minute'
    ) ORDER BY u.name, u.id`,
    sql`WITH settings AS (
      SELECT (now() AT TIME ZONE ${DASHBOARD_TIME_ZONE}::text)::date AS today, ${DASHBOARD_TIME_ZONE}::text AS zone
    ), days AS (
      SELECT today - offset_days AS day FROM settings CROSS JOIN generate_series(0, ${TRAFFIC_DAYS - 1}::integer) AS offset_days
    ), daily AS (
      SELECT (m.created_at AT TIME ZONE settings.zone)::date AS day, c.platform,
        count(*) FILTER (WHERE m.direction = 'inbound')::integer AS incoming,
        count(*) FILTER (WHERE m.direction = 'outbound' AND m.status IN ('sent', 'delivered', 'read'))::integer AS outgoing
      FROM messages m JOIN conversations t ON t.id = m.conversation_id JOIN contacts c ON c.id = t.contact_id
      CROSS JOIN settings
      WHERE m.created_at >= ((settings.today - ${TRAFFIC_DAYS - 1}::integer)::timestamp AT TIME ZONE settings.zone)
        AND m.created_at < ((settings.today + 1)::timestamp AT TIME ZONE settings.zone)
      GROUP BY 1, 2
    )
    SELECT to_char(days.day, 'YYYY-MM-DD') AS day, channels.platform,
      coalesce(daily.incoming, 0) AS incoming, coalesce(daily.outgoing, 0) AS outgoing
    FROM days CROSS JOIN (VALUES ('whatsapp'), ('instagram')) AS channels(platform)
    LEFT JOIN daily ON daily.day = days.day AND daily.platform = channels.platform
    ORDER BY days.day, channels.platform`,
  ]);
  return { online, traffic } as DashboardSnapshot;
}
