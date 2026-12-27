import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { buildApp } from "../server/app";
import { scoreVersion } from "../server/scoring";
import { prepareReminderEmails, prepareStreakEmails } from "../server/email-reminders";
import {
  reminderClock,
  validReminderSchedule,
} from "../server/email-reminders-policy";
import {
  confirmEmailSubscription,
  deliverEmails,
  emailExperimentReport,
  emailSettings,
  hashAddress,
  notificationSnapshot,
  prepareRankEmails,
  queueDisplacements,
  requestEmailSubscription,
  signEmailToken,
  stopEmails,
  type EmailConfig,
} from "../server/email-core";
import {
  EMAIL_CONSENT_VERSION,
  LEGACY_EMAIL_CONSENT_VERSION,
} from "../src/emailConsent";
const db = process.env.TEST_DATABASE_URL;
const now = Date.parse("2026-11-02T16:00:00Z"); // Monday 19:00 Moscow.
const config: EmailConfig = {
  origin: "https://mail.test",
  secret: "local-test-secret-at-least-32-characters",
  apiKey: "local-only",
  projectId: "test",
  from: "hello@example.com",
  replyTo: "hello@example.com",
  enabled: true,
  yandexEmail: true,
  deliveryReady: true,
};
describe("Reminder schedule boundaries", () => {
  it("uses Moscow weekdays and rejects duplicate days, missing consent switches and quiet-hour times", () => {
    expect(reminderClock(now)).toMatchObject({
      day: "2026-11-02",
      weekday: 1,
      minutes: 19 * 60,
    });
    expect(
      validReminderSchedule({ enabled: true, days: [1, 3, 5], time: "19:00" }),
    ).toBe(true);
    for (const value of [
      { enabled: true, days: [], time: "19:00" },
      { enabled: true, days: [1, 1], time: "19:00" },
      { enabled: true, days: [8], time: "19:00" },
      { enabled: true, days: [1], time: "09:59" },
      { enabled: true, days: [1], time: "21:00" },
      { days: [1], time: "19:00" },
    ])
      expect(validReminderSchedule(value)).toBe(false);
  });
});
(db ? describe : describe.skip)(
  "General Playne consent and reminder PostgreSQL",
  () => {
    let admin: Pool, pool: Pool, app: Awaited<ReturnType<typeof buildApp>>;
    const tx = async <T>(fn: (c: any) => Promise<T>) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const r = await fn(c);
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    };
    const person = async () => {
      const id = (
        await pool.query(
          "INSERT INTO playne_users(nickname) VALUES('Проверка писем') RETURNING id",
        )
      ).rows[0].id as string;
      const token = randomBytes(32).toString("base64url");
      await pool.query(
        "INSERT INTO playne_auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash("sha256").update(token).digest("hex"), id],
      );
      return {
        id,
        cookie: "playne_session=" + token,
        email: id + "@example.com",
      };
    };
    async function subscribe(version = EMAIL_CONSENT_VERSION) {
      const p = await person();
      await pool.query(
        "INSERT INTO playne_identities(provider,subject,user_id,provider_email,email_received_at) VALUES('yandex',$1,$2,$3,now())",
        [p.id, p.id, p.email],
      );
      await tx((c) =>
        requestEmailSubscription(
          c,
          config,
          p.id,
          p.email,
          "test",
          now,
          version,
        ),
      );
      return p;
    }
    const contact = async (id: string) =>
      (
        await pool.query(
          "SELECT * FROM playne_email_contacts WHERE user_id=$1",
          [id],
        )
      ).rows[0];
    const post = (cookie: string, url: string, payload: any) =>
      app.inject({
        method: "POST",
        url,
        headers: { origin: config.origin, cookie },
        payload,
      });
    const remote = () =>
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ status: "success", job_id: "local-job" }),
          ),
      );
    async function played(id: string, at = now - 3600000) {
      await pool.query(
        "INSERT INTO playne_games(browser_hash,owner_id,game,mode,challenge,answers,score_units,completed_at) VALUES('mail-test',$1,'rotate','practice','{}','[]',0,$2)",
        [id, new Date(at)],
      );
    }
    async function rankEvent(id: string) {
      await pool.query(
        "INSERT INTO playne_games(browser_hash,owner_id,game,version,challenge,score_units,completed_at,published_at) VALUES('mail-test',$1,'colorfle',$2,'{}',3500,$3,$3)",
        [id, scoreVersion("colorfle"), new Date(now - 86400000)],
      );
      const before = await notificationSnapshot(pool, "colorfle", "classic"),
        rival = await person();
      const cause = (
        await pool.query(
          "INSERT INTO playne_games(browser_hash,owner_id,game,version,challenge,score_units,completed_at,published_at) VALUES('mail-test',$1,'colorfle',$2,'{}',4000,$3,$3) RETURNING id",
          [rival.id, scoreVersion("colorfle"), new Date(now - 86400000)],
        )
      ).rows[0].id;
      await queueDisplacements(
        pool,
        before,
        rival.id,
        cause,
        "colorfle",
        "classic",
      );
      await pool.query("UPDATE playne_email_events SET created_at=$1", [
        new Date(now - 31 * 60000),
      ]);
    }
    beforeAll(async () => {
      if (!db || new URL(db).pathname !== "/playne_test")
        throw Error("Isolated test database required");
      admin = new Pool({ connectionString: db });
      await admin.query("CREATE SCHEMA IF NOT EXISTS playne_reminder_test");
      pool = new Pool({
        connectionString: db,
        options: "-c search_path=playne_reminder_test",
      });
      await pool.query(readFileSync("server/schema.sql", "utf8"));
      await pool.query(readFileSync("server/reminders-schema.sql", "utf8"));
      app = await buildApp(
        pool,
        {
          origin: config.origin,
          yandexId: "test",
          yandexSecret: "test",
          redirect: config.origin + "/api/auth/yandex/callback",
          secure: true,
          revision: "reminders-test",
          email: config,
        },
        (async (url: any) =>
          new Response(
            JSON.stringify(
              String(url).includes("/token")
                ? { access_token: "local" }
                : {
                    id: "scope-oauth",
                    client_id: "test",
                    first_name: "Проверка",
                    default_email: "oauth-scope@example.com",
                  },
            ),
          )) as typeof fetch,
      );
    });
    beforeEach(async () => {
      await pool.query(
        "TRUNCATE playne_users,playne_games,playne_email_suppressions,playne_email_callbacks CASCADE",
      );
    });
    afterAll(async () => {
      await app?.close();
      await pool?.end();
      await admin?.query("DROP SCHEMA playne_reminder_test CASCADE");
      await admin?.end();
    });
    it("preserves legacy rank-only consent and requires explicit general consent for an upgrade", async () => {
      const p = await subscribe(LEGACY_EMAIL_CONSENT_VERSION);
      expect(await contact(p.id)).toMatchObject({
        purpose: "rank",
        reminders_enabled: false,
        consent_version: LEGACY_EMAIL_CONSENT_VERSION,
      });
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
      expect(
        (
          await post(p.cookie, "/api/email/reminders", {
            enabled: true,
            days: [1],
            time: "19:00",
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await post(p.cookie, "/api/email/settings", {
            enabled: true,
            email: p.email,
            consentVersion: EMAIL_CONSENT_VERSION,
          })
        ).statusCode,
      ).toBe(400);
      const upgraded = await post(p.cookie, "/api/email/settings", {
        enabled: true,
        email: p.email,
        consentVersion: EMAIL_CONSENT_VERSION,
        dataConsent: true,
      });
      expect(upgraded.statusCode, upgraded.body).toBe(200);
      expect(upgraded.json()).toMatchObject({
        purpose: "general",
        enabled: true,
        reminders: {
          enabled: true,
          days: [1, 3, 5],
          time: "19:00",
          timezone: "Europe/Moscow",
        },
      });
      expect(
        (
          await pool.query(
            "SELECT version FROM playne_email_consents WHERE user_id=$1 AND action='requested' ORDER BY id",
            [p.id],
          )
        ).rows.map((r) => r.version),
      ).toEqual([LEGACY_EMAIL_CONSENT_VERSION, EMAIL_CONSENT_VERSION]);
    });
    it("keeps persisted legacy OAuth consent narrow, opt-out sign-in neutral, and explicit OAuth upgrade general", async () => {
      const oauth = async (version?: string) => {
        const start = await app.inject(
          version
            ? {
                method: "POST",
                url: "/api/auth/yandex/start",
                headers: { origin: config.origin },
                payload: {
                  emailOptIn: true,
                  consentVersion: version,
                  dataConsent: true,
                },
              }
            : { url: "/api/auth/yandex/start" },
        );
        expect([200, 302]).toContain(start.statusCode);
        const url = version ? start.json().url : start.headers.location;
        const state = new URL(url).searchParams.get("state");
        const cookie = start.cookies
          .map((c) => c.name + "=" + c.value)
          .join("; ");
        const cb = await app.inject({
          url: `/api/auth/yandex/callback?state=${state}&code=local`,
          headers: { cookie },
        });
        expect(cb.headers.location).toContain("auth=success");
      };
      await oauth(LEGACY_EMAIL_CONSENT_VERSION);
      let row = (await pool.query("SELECT * FROM playne_email_contacts"))
        .rows[0];
      expect(row).toMatchObject({
        purpose: "rank",
        reminders_enabled: false,
        enabled: true,
      });
      await oauth();
      expect((await contact(row.user_id)).purpose).toBe("rank");
      await oauth(EMAIL_CONSENT_VERSION);
      expect(await contact(row.user_id)).toMatchObject({
        purpose: "general",
        reminders_enabled: true,
        enabled: true,
      });
    });
    it("queues one due reminder across concurrent workers and skips unselected days and quiet hours", async () => {
      const p = await subscribe();
      for (const time of [
        now - 60000,
        Date.parse("2026-11-03T16:00:00Z"),
        Date.parse("2026-11-02T18:00:00Z"),
      ])
        await prepareReminderEmails(pool, config, time);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
      await Promise.all([
        prepareReminderEmails(pool, config, now),
        prepareReminderEmails(pool, config, now),
      ]);
      const rows = (await pool.query("SELECT * FROM playne_email_outbox")).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        user_id: p.id,
        kind: "reminder",
        status: "pending",
      });
      expect(JSON.stringify(rows[0].payload)).not.toContain("score");
    });
    const dayMs = 86400000;
    async function previousReminder(id: string, daysAgo: number, visit = false) {
      await pool.query(
        `INSERT INTO playne_email_outbox(user_id,generation,kind,variant,experiment,payload,status,
           submitted_at,raw_click_at,visited_at,opened_at)
         SELECT user_id,generation,'reminder','A','prior','{}','accepted',$2,$2,
           CASE WHEN $3 THEN $2::timestamptz END,$2 FROM playne_email_contacts WHERE user_id=$1`,
        [id, new Date(now - daysAgo * dayMs), visit],
      );
    }
    const queued = async () => (await pool.query(
      "SELECT count(*)::int AS n FROM playne_email_outbox WHERE status='pending' AND kind='reminder'",
    )).rows[0].n;

    it("honours rolling 168h even after changing preferred days and rechecks the queue at delivery", async () => {
      const p = await subscribe();
      await previousReminder(p.id, 7 - 1 / 1440, true);
      await prepareReminderEmails(pool, config, now);
      expect((await emailExperimentReport(pool, now)).reminders).toEqual({active:1,paused:0,waiting:1});
      expect(await queued()).toBe(0);
      await prepareReminderEmails(pool, config, now + 60000);
      expect(await queued()).toBe(1);
      await previousReminder(p.id, 2, true);
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, now + 60000);
      expect(send).not.toHaveBeenCalled();
      expect(await queued()).toBe(0);
    });
    it("pauses only general reminders after two ignored messages, even with opens and raw clicks", async () => {
      const p = await subscribe();
      await previousReminder(p.id, 14);
      await previousReminder(p.id, 7);
      await prepareReminderEmails(pool, config, now);
      expect((await emailExperimentReport(pool, now)).reminders).toEqual({active:1,paused:1,waiting:0});
      expect((await emailExperimentReport(pool, now, p.id)).reminders.active).toBe(0);
      expect(await queued()).toBe(0);
      await prepareReminderEmails(pool, config, now + 14 * dayMs);
      expect(await queued()).toBe(0);
      await prepareReminderEmails(pool, config, now + 21 * dayMs);
      expect(await queued()).toBe(1);
    });
    it("honours a confirmed visit and does not block a personal rank alert during a pause", async () => {
      const a = await subscribe(), b = await subscribe();
      for (const p of [a,b]) {
        await previousReminder(p.id,14);
        await previousReminder(p.id,7,p === a);
      }
      await prepareReminderEmails(pool, config, now);
      expect(await queued()).toBe(1);
      await rankEvent(b.id);
      await prepareRankEmails(pool, config, now);
      expect((await pool.query("SELECT user_id,kind FROM playne_email_outbox WHERE status='pending'")).rows)
        .toEqual(expect.arrayContaining([{user_id:a.id,kind:"reminder"},{user_id:b.id,kind:"rank"}]));
    });
    it("skips a completed zero-score private game both before preparation and before delivery", async () => {
      const p = await subscribe();
      await played(p.id);
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
      await pool.query("DELETE FROM playne_games WHERE owner_id=$1", [p.id]);
      await prepareReminderEmails(pool, config, now);
      await played(p.id);
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, now);
      expect(send).not.toHaveBeenCalled();
      expect(
        (await pool.query("SELECT status FROM playne_email_outbox")).rows[0]
          .status,
      ).toBe("cancelled");
    });
    it("sends one streak reminder during the freeze and tracks game links", async () => {
      const at = Date.parse("2026-11-14T09:00:00Z");
      const p = await subscribe();
      const legacy = await subscribe(LEGACY_EMAIL_CONSENT_VERSION);
      for (const id of [p.id, legacy.id]) await played(id, at - 2 * 86400000);
      await prepareStreakEmails(pool, config, at - 1);
      expect((await pool.query("SELECT id FROM playne_email_outbox")).rowCount).toBe(0);
      await Promise.all([prepareStreakEmails(pool, config, at), prepareStreakEmails(pool, config, at)]);
      expect((await pool.query("SELECT user_id,kind FROM playne_email_outbox")).rows)
        .toEqual([{ user_id: p.id, kind: "streak" }]);
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, at);
      expect(send).toHaveBeenCalledTimes(1);
      const request = (send.mock.calls[0] as unknown as [unknown, RequestInit])[1];
      const { message } = JSON.parse(String(request.body));
      expect(message.tags).toEqual(["streak-freeze-v1"]);
      expect(message.body.html).toContain("Разминка для ума");
      expect(message.body.html).toContain("1 день");
      expect(message.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      const row = (await pool.query("SELECT id FROM playne_email_outbox")).rows[0];
      const token = signEmailToken(config, "click", { o: row.id, exp: Date.now() + 60000 });
      const click = await app.inject("/api/email/click/" + token + "?target=brain");
      expect(click.headers.location).toContain("/brain/?from_email=1");
      expect(click.headers.location).toContain("utm_campaign=streak-freeze&utm_content=brain");
      await played(p.id, at);
      await prepareStreakEmails(pool, config, at + 2 * 86400000);
      expect((await pool.query("SELECT id FROM playne_email_outbox")).rowCount).toBe(1);
      await played(p.id, at + 5 * 86400000);
      await prepareStreakEmails(pool, config, at + 7 * 86400000);
      expect((await pool.query("SELECT id FROM playne_email_outbox")).rowCount).toBe(2);
    });
    it("cancels a queued streak reminder after a completed game or an expired freeze", async () => {
      const at = Date.parse("2026-11-14T09:00:00Z");
      const returned = await subscribe();
      const expired = await subscribe();
      for (const id of [returned.id, expired.id]) await played(id, at - 2 * 86400000);
      await prepareStreakEmails(pool, config, at);
      await played(returned.id, at);
      await pool.query("UPDATE playne_email_outbox SET available_at=$2 WHERE user_id=$1",
        [expired.id, new Date(at + 86400000)]);
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, at);
      expect((await pool.query("SELECT status FROM playne_email_outbox WHERE user_id=$1", [returned.id])).rows[0].status).toBe("cancelled");
      await deliverEmails(pool, config, send as typeof fetch, at + 86400000);
      expect(send).not.toHaveBeenCalled();
      expect((await pool.query("SELECT status FROM playne_email_outbox")).rows)
        .toEqual([{ status: "cancelled" }, { status: "cancelled" }]);
    });
    it("shares rank and reminder budgets at preparation and delivery", async () => {
      const p = await subscribe();
      await rankEvent(p.id);
      await prepareRankEmails(pool, config, now);
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT kind FROM playne_email_outbox")).rows.map(
          (r) => r.kind,
        ),
      ).toEqual(["rank"]);
      const c = await contact(p.id);
      await pool.query(
        "INSERT INTO playne_email_outbox(user_id,generation,kind,variant,experiment,reminder_day,payload,available_at) VALUES($1,$2,'reminder','A','playne-reminders-v1',$3,$4,$5)",
        [
          p.id,
          c.generation,
          "2026-11-02",
          JSON.stringify({ email: p.email, day: "2026-11-02" }),
          new Date(now),
        ],
      );
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, now);
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        (
          await pool.query(
            "SELECT status FROM playne_email_outbox ORDER BY kind",
          )
        ).rows
          .map((r) => r.status)
          .sort(),
      ).toEqual(["accepted", "pending"]);
      await prepareReminderEmails(pool, config, now + 60000);
      expect(
        (await pool.query("SELECT count(*)::int n FROM playne_email_outbox"))
          .rows[0].n,
      ).toBe(2);
    });
    it("enforces three combined marketing messages in a rolling seven-day window", async () => {
      const p = await subscribe(),
        c = await contact(p.id);
      for (let i = 0; i < 3; i++)
        await pool.query(
          "INSERT INTO playne_email_outbox(user_id,generation,kind,variant,experiment,payload,status,submitted_at) VALUES($1,$2,$3,'A','mail-budget-test',$4,'accepted',$5)",
          [
            p.id,
            c.generation,
            i % 2 ? "rank" : "reminder",
            JSON.stringify({ email: p.email }),
            new Date(now - (2 + i) * 86400000),
          ],
        );
      await rankEvent(p.id);
      await prepareRankEmails(pool, config, now);
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT count(*)::int n FROM playne_email_outbox"))
          .rows[0].n,
      ).toBe(3);
    });
    it("retries an explicit provider429 with the same idempotency key", async () => {
      await subscribe();
      await prepareReminderEmails(pool, config, now);
      const bodies: any[] = [];
      let limited = true;
      const send = vi.fn(async (_url: any, options: any) => {
        bodies.push(JSON.parse(options.body));
        return new Response(
          JSON.stringify(
            limited
              ? { status: "error", code: 429 }
              : { status: "success", job_id: "retry" },
          ),
          { status: limited ? 429 : 200 },
        );
      });
      await deliverEmails(pool, config, send as typeof fetch, now);
      expect(
        (
          await pool.query(
            "SELECT status,submitted_at FROM playne_email_outbox",
          )
        ).rows[0],
      ).toMatchObject({ status: "pending", submitted_at: null });
      limited = false;
      await deliverEmails(pool, config, send as typeof fetch, now + 16 * 60000);
      expect(bodies[0].message.idempotence_key).toBe(
        bodies[1].message.idempotence_key,
      );
      expect(
        (await pool.query("SELECT status FROM playne_email_outbox")).rows[0]
          .status,
      ).toBe("accepted");
      expect(bodies[1].message.headers["List-Unsubscribe-Post"]).toBe(
        "List-Unsubscribe=One-Click",
      );
    });
    it("honors suppression and one-click unsubscribe for every pending marketing kind", async () => {
      const p = await subscribe();
      await pool.query(
        "INSERT INTO playne_email_suppressions(address_hash,reason) VALUES($1,'hard_bounced')",
        [hashAddress(config, p.email)],
      );
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
      await pool.query("DELETE FROM playne_email_suppressions");
      await prepareReminderEmails(pool, config, now);
      const savedContact = await contact(p.id);
      await pool.query(
        "INSERT INTO playne_email_outbox(user_id,generation,kind,variant,experiment,payload) VALUES($1,$2,'rank','A','rank-email-design-v1',$3)",
        [p.id, savedContact.generation, JSON.stringify({ email: p.email })],
      );
      const c = await contact(p.id),
        token = signEmailToken(config, "unsubscribe", { g: c.generation });
      const unsub = await app.inject({
        method: "POST",
        url: "/api/email/unsubscribe/" + token,
        payload: { "List-Unsubscribe": "One-Click" },
      });
      expect(unsub.statusCode, unsub.body).toBe(200);
      expect((await contact(p.id)).enabled).toBe(false);
      const send = remote();
      await deliverEmails(pool, config, send as typeof fetch, now);
      expect(send).not.toHaveBeenCalled();
      const cancelled = (
        await pool.query("SELECT status FROM playne_email_outbox")
      ).rows;
      expect(cancelled).toHaveLength(2);
      expect(cancelled.every((row) => row.status === "cancelled")).toBe(true);
    });
    it("never retries a reminder with an ambiguous network outcome", async () => {
      await subscribe();
      await prepareReminderEmails(pool, config, now);
      const send = vi.fn(async () => {
        throw Error("ambiguous network timeout");
      });
      await deliverEmails(pool, config, send as typeof fetch, now);
      expect(
        (await pool.query("SELECT status FROM playne_email_outbox")).rows[0]
          .status,
      ).toBe("uncertain");
      await prepareReminderEmails(pool, config, now + 20 * 60000);
      await deliverEmails(pool, config, send as typeof fetch, now + 20 * 60000);
      expect(send).toHaveBeenCalledTimes(1);
    });
    it("keeps old manual confirmation tokens rank-only and audits their original consent version", async () => {
      const p = await person();
      await tx((c) =>
        requestEmailSubscription(
          c,
          config,
          p.id,
          p.email,
          "test",
          now,
          LEGACY_EMAIL_CONSENT_VERSION,
        ),
      );
      const saved = await contact(p.id);
      await tx((c) =>
        confirmEmailSubscription(
          c,
          config,
          signEmailToken(config, "confirm", {
            g: saved.generation,
            exp: now + 86400000,
          }),
          now,
        ),
      );
      expect(await contact(p.id)).toMatchObject({
        purpose: "rank",
        reminders_enabled: false,
        consent_version: LEGACY_EMAIL_CONSENT_VERSION,
        enabled: true,
      });
      const audit = (
        await pool.query(
          "SELECT version FROM playne_email_consents WHERE user_id=$1 AND action='confirmed'",
          [p.id],
        )
      ).rows;
      expect(audit.map((row) => row.version)).toEqual([
        LEGACY_EMAIL_CONSENT_VERSION,
      ]);
    });
    it("migrates pre-existing enabled rank contacts conservatively and idempotently", async () => {
      const p = await person();
      await pool.query(
        "INSERT INTO playne_email_contacts(user_id,email,verified_at,enabled,consent_at,consent_version,variant) VALUES($1,$2,now(),true,now(),$3,'A')",
        [p.id, p.email, LEGACY_EMAIL_CONSENT_VERSION],
      );
      await pool.query(readFileSync("server/reminders-schema.sql", "utf8"));
      await pool.query(readFileSync("server/reminders-schema.sql", "utf8"));
      expect(await contact(p.id)).toMatchObject({
        purpose: "rank",
        reminders_enabled: false,
        enabled: true,
      });
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
    });
    it("validates native schedule settings and pauses reminders without cancelling rank consent", async () => {
      const p = await subscribe();
      for (const body of [
        { enabled: true, days: [1, 1], time: "19:00" },
        { enabled: true, days: [1], time: "21:00" },
      ])
        expect(
          (await post(p.cookie, "/api/email/reminders", body)).statusCode,
        ).toBe(400);
      const saved = await post(p.cookie, "/api/email/reminders", {
        enabled: false,
        days: [2, 4],
        time: "10:30",
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json()).toMatchObject({
        enabled: true,
        purpose: "general",
        reminders: { enabled: false, days: [2, 4], time: "10:30" },
      });
      await prepareReminderEmails(pool, config, now);
      expect(
        (await pool.query("SELECT * FROM playne_email_outbox")).rowCount,
      ).toBe(0);
    });
  },
);
