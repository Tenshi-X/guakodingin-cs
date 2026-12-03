import { db } from "./db";
import { syncConversationStatuses } from "./inbox";
import { DASHBOARD_TIME_ZONE, PRESENCE_MINUTES, type DashboardSnapshot, type ChannelTraffic, type TrafficChannel, type TrafficPeriod, type TrafficRow } from "./dashboard-types";

export async function getDashboard(period: TrafficPeriod, channel: TrafficChannel): Promise<DashboardSnapshot> {
  await syncConversationStatuses();
  const sql = db();
  const settings = sql`SELECT zone, (now() AT TIME ZONE zone)::date AS today, ${period - 1}::integer AS days_back
    FROM (VALUES (${DASHBOARD_TIME_ZONE}::text)) AS timezone(zone)`;
  const [metrics, queue, agents] = await Promise.all([
    sql`WITH settings AS (${settings}),
    days AS (SELECT today - day_offset AS day FROM settings CROSS JOIN generate_series(0, days_back) AS day_offset),
    platforms(platform) AS (VALUES ('whatsapp'), ('instagram')),
    aggregate AS (
      SELECT (m.created_at AT TIME ZONE s.zone)::date AS day, c.platform,
        count(*) FILTER (WHERE m.direction = 'inbound')::integer AS incoming,
        count(*) FILTER (WHERE m.direction = 'outbound' AND m.status IN ('sent', 'delivered', 'read'))::integer AS outgoing,
        count(*) FILTER (WHERE m.direction = 'outbound' AND m.status = 'failed')::integer AS failed,
        count(DISTINCT m.conversation_id) FILTER (WHERE m.direction = 'inbound' OR m.status IN ('sent', 'delivered', 'read'))::integer AS conversations
      FROM messages m JOIN conversations t ON t.id = m.conversation_id JOIN contacts c ON c.id = t.contact_id
      CROSS JOIN settings s
      WHERE m.created_at >= ((s.today - s.days_back)::timestamp AT TIME ZONE s.zone)
        AND m.created_at < ((s.today + 1)::timestamp AT TIME ZONE s.zone)
      GROUP BY GROUPING SETS (((m.created_at AT TIME ZONE s.zone)::date, c.platform), (c.platform))
    ), buckets AS (
      SELECT platforms.platform, slots.day FROM platforms CROSS JOIN (
        SELECT day FROM days UNION ALL SELECT NULL::date
      ) AS slots
    )
    SELECT to_char(b.day, 'YYYY-MM-DD') AS day, b.platform, coalesce(a.incoming, 0) AS incoming,
      coalesce(a.outgoing, 0) AS outgoing, coalesce(a.failed, 0) AS failed, coalesce(a.conversations, 0) AS conversations
    FROM buckets b LEFT JOIN aggregate a ON a.platform = b.platform AND a.day IS NOT DISTINCT FROM b.day
    ORDER BY b.day, b.platform`,
    sql`SELECT c.platform,
      count(*) FILTER (WHERE t.status = 'open')::integer AS open,
      count(*) FILTER (WHERE t.status = 'pending')::integer AS pending,
      count(*) FILTER (WHERE t.status = 'closed')::integer AS closed,
      count(*) FILTER (WHERE t.status = 'open' AND t.assigned_to IS NULL)::integer AS unassigned,
      count(*) FILTER (WHERE t.unread_count > 0)::integer AS unread
    FROM conversations t JOIN contacts c ON c.id = t.contact_id GROUP BY c.platform`,
    sql`WITH settings AS (${settings}),
    assigned AS (
      SELECT t.assigned_to AS id, count(*)::integer AS total FROM conversations t JOIN contacts c ON c.id = t.contact_id
      WHERE t.status <> 'closed' AND t.assigned_to IS NOT NULL AND (${channel} = 'all' OR c.platform = ${channel}) GROUP BY 1
    ), replies AS (
      SELECT m.sent_by AS id, count(*)::integer AS total FROM messages m JOIN conversations t ON t.id = m.conversation_id
      JOIN contacts c ON c.id = t.contact_id CROSS JOIN settings s
      WHERE m.direction = 'outbound' AND m.status IN ('sent', 'delivered', 'read')
        AND (${channel} = 'all' OR c.platform = ${channel})
        AND m.created_at >= ((s.today - s.days_back)::timestamp AT TIME ZONE s.zone)
        AND m.created_at < ((s.today + 1)::timestamp AT TIME ZONE s.zone) GROUP BY 1
    ) SELECT u.id, u.name, EXISTS (
      SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()
        AND s.last_seen_at > now() - ${PRESENCE_MINUTES}::integer * interval '1 minute'
    ) AS online, coalesce(replies.total, 0) AS replies, coalesce(assigned.total, 0) AS assigned
    FROM app_users u LEFT JOIN replies ON replies.id = u.id LEFT JOIN assigned ON assigned.id = u.id
    ORDER BY online DESC, u.name, u.id`,
  ]);
  return {
    traffic: metrics.filter(({ day }) => day !== null) as TrafficRow[],
    channels: metrics.filter(({ day }) => day === null) as ChannelTraffic[],
    queue: queue as DashboardSnapshot["queue"], agents: agents as DashboardSnapshot["agents"],
  };
}
