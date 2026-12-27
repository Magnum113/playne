import type { PoolClient } from "pg";

// Keep the rolling cap across changes of address/schedule. For an engagement
// pause use accepted general reminders for the current subscription only.
// Mail pixel opens and link scanners are not proof of a visit to Playne.
const capUntil = `(SELECT max(o.submitted_at) + interval '168 hours'
     FROM playne_email_outbox o WHERE o.user_id=contact.user_id
       AND o.kind='reminder' AND o.submitted_at IS NOT NULL)`;
const pauseUntil = `(SELECT CASE WHEN count(*)=2 AND bool_and(unanswered)
        AND max(sent) - min(sent) < interval '672 hours'
        THEN max(sent) + interval '672 hours' END
     FROM (
       SELECT o.submitted_at sent,
         o.visited_at IS NULL AND o.game_started_at IS NULL AND o.game_completed_at IS NULL AS unanswered
       FROM playne_email_outbox o
       WHERE o.user_id=contact.user_id AND o.generation=contact.generation
         AND o.kind='reminder' AND o.status='accepted' AND o.submitted_at IS NOT NULL
       ORDER BY o.submitted_at DESC, o.id DESC LIMIT 2
     ) recent)`;
export const reminderNextSQL = `greatest(${capUntil}, ${pauseUntil})`;

// Count each subscriber once. A four-week pause takes priority over the
// shorter weekly cap, even in the week immediately following the second mail.
export async function reminderSummary(
  db: Pick<PoolClient, "query">, now: number, version: string, admin?: string,
) {
  const { rows } = await db.query(
    `WITH limits AS (
       SELECT ${capUntil} AS weekly, ${pauseUntil} AS pause
       FROM playne_email_contacts contact
       WHERE enabled AND purpose='general' AND reminders_enabled
         AND NOT provider_unsubscribed AND verified_at IS NOT NULL
         AND consent_version=$2 AND user_id::text IS DISTINCT FROM $3
     )
     SELECT count(*)::int AS active,
       count(*) FILTER(WHERE pause>$1)::int AS paused,
       count(*) FILTER(WHERE weekly>$1 AND (pause IS NULL OR pause<=$1))::int AS waiting
     FROM limits`, [new Date(now),version,admin ?? null],
  );
  return rows[0] as {active:number;paused:number;waiting:number};
}

export async function reminderAllowed(
  c: Pick<PoolClient, "query">, userId: string, now: number,
) {
  const { rows } = await c.query(
    `SELECT coalesce(${reminderNextSQL} <= $2::timestamptz, true) AS allowed
     FROM playne_email_contacts contact WHERE user_id=$1`,
    [userId, new Date(now)],
  );
  return rows[0]?.allowed === true;
}

export const DEFAULT_REMINDERS = {
  enabled: true,
  days: [1, 3, 5],
  time: "19:00",
  timezone: "Europe/Moscow",
} as const;
export function reminderClock(now: number) {
  const date = new Date(now + 3 * 3600000);
  return {
    day: date.toISOString().slice(0, 10),
    weekday: date.getUTCDay() || 7,
    minutes: date.getUTCHours() * 60 + date.getUTCMinutes(),
  };
}
export function validReminderSchedule(
  value: any,
): value is { enabled: boolean; days: number[]; time: string } {
  if (
    typeof value?.enabled !== "boolean" ||
    !Array.isArray(value.days) ||
    value.days.length < 1 ||
    value.days.length > 7 ||
    new Set(value.days).size !== value.days.length ||
    !value.days.every(
      (day: unknown) =>
        Number.isInteger(day) && Number(day) >= 1 && Number(day) <= 7,
    ) ||
    !/^(?:1[0-9]|20):[0-5][0-9]$/.test(value.time ?? "")
  )
    return false;
  return true;
}
export function remindersEnabled(contact: any) {
  return contact?.purpose === "general" && contact.reminders_enabled;
}
export function reminderDue(contact: any, now: number) {
  const clock = reminderClock(now);
  const [hours, minutes] = String(contact.reminder_time).split(":").map(Number);
  return (
    remindersEnabled(contact) &&
    (contact.reminder_days ?? []).includes(clock.weekday) &&
    Number.isFinite(hours) &&
    Number.isFinite(minutes) &&
    clock.minutes >= hours * 60 + minutes &&
    clock.minutes >= 600 &&
    clock.minutes < 1260
  );
}
export async function playedToday(
  c: Pick<PoolClient, "query">,
  userId: string,
  now: number,
) {
  const day = reminderClock(now).day;
  return !!(
    await c.query(
      "SELECT 1 FROM playne_games WHERE owner_id=$1 AND completed_at>=($2::date AT TIME ZONE 'Europe/Moscow') AND completed_at<(($2::date+1) AT TIME ZONE 'Europe/Moscow') LIMIT 1",
      [userId, day],
    )
  ).rowCount;
}
