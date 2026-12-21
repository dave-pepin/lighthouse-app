import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmailBatch, buildAgentEmail } from "@/lib/notify";
import {
  chicagoToday,
  findAnniversaryDigestRecipients,
  buildAnniversaryDigestMessage,
  buildAnniversaryDigestSubject,
} from "@/lib/anniversaryDigest";
import { runWithConcurrencyLimit } from "@/lib/concurrency";
import { withProductionMonitor } from "@/lib/cronMonitor";

export const maxDuration = 300;

const CONCURRENCY_LIMIT = 10;
const PAGE = 1000;

// Meant to be polled every Friday at 7:00am Central (a cron-job.org job
// alongside the other digests). Emails each agent the home anniversaries
// of their contacts that fall 7-13 days later — see lib/anniversaryDigest.js.
// Agent-facing only: nothing here goes to a client.
// Does nothing on any other day unless ?force=1, so a mis-scheduled
// trigger can't send a second, overlapping email mid-week; and
// users.last_anniversary_digest_sent_at stops a repeat on the same Friday.
export async function GET(request) {
  const providedSecret =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    request.nextUrl.searchParams.get("secret");

  if (!process.env.CRON_SECRET || providedSecret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const origin = `https://${request.headers.get("host")}`;
  const force = request.nextUrl.searchParams.get("force") === "1";

  try {
    const response = await withProductionMonitor(
      "send-anniversary-digest",
      async () => runAnniversaryDigest(origin, force),
      {
        schedule: { type: "crontab", value: "0 7 * * 5" },
        timezone: "America/Chicago",
        checkinMargin: 90,
        maxRuntime: 10,
      }
    );
    await Sentry.flush(2000);
    return response;
  } catch (err) {
    Sentry.captureException(err);
    await Sentry.flush(2000);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

async function runAnniversaryDigest(origin, force) {
  const now = new Date();
  const today = chicagoToday(now);
  if (today.weekday !== 5 && !force) {
    return NextResponse.json({ skipped: "Not Friday in Chicago." });
  }

  const admin = createAdminClient();

  // Every contact with an anniversary, paged (Supabase caps a select at 1,000 rows).
  const contacts = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("contacts")
      .select("id, agent_id, first_name, last_name, street, city, phone, email, anniversary_date")
      .not("anniversary_date", "is", null)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    contacts.push(...data);
    if (data.length < PAGE) break;
  }

  const agentIds = [...new Set(contacts.map((c) => c.agent_id))];
  const agents = [];
  for (let i = 0; i < agentIds.length; i += 200) {
    const { data, error } = await admin
      .from("users")
      .select("id, email, full_name, anniversary_digest_enabled, last_anniversary_digest_sent_at, emails_paused_until")
      .in("id", agentIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
    agents.push(...data);
  }

  // Agents who paused their reminder emails in Settings get none this week.
  const todayIso = `${today.y}-${String(today.m).padStart(2, "0")}-${String(today.d).padStart(2, "0")}`;
  const activeAgents = agents.filter((a) => !a.emails_paused_until || todayIso > String(a.emails_paused_until).slice(0, 10));
  const { window, recipients } = findAnniversaryDigestRecipients({ contacts, agents: activeAgents, today, now });

  const emails = recipients.map((recipient) =>
    buildAgentEmail({
      to: recipient.email,
      subject: buildAnniversaryDigestSubject(recipient),
      message: buildAnniversaryDigestMessage(recipient, window, origin),
    })
  );
  const emailResults = await sendEmailBatch(emails);

  let sent = 0;
  let failed = 0;
  const details = [];

  await runWithConcurrencyLimit(recipients, CONCURRENCY_LIMIT, async (recipient, i) => {
    const result = emailResults[i];
    if (result.ok) {
      await admin.from("users").update({ last_anniversary_digest_sent_at: new Date().toISOString() }).eq("id", recipient.agentId);
      sent++;
    } else {
      failed++;
      details.push({ agentId: recipient.agentId, error: result.error });
      Sentry.captureException(new Error(result.error));
    }
  });

  return NextResponse.json({ contactsChecked: contacts.length, eligible: recipients.length, sent, failed, details });
}
