import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmailBatch, buildAgentEmail } from "@/lib/notify";
import { todayCentral } from "@/lib/callRhythm";
import { groupWeek, isWeekday, isPaused, leftThisWeek, buildCallDigestSubject, buildCallDigestMessage } from "@/lib/callDigest";
import { runWithConcurrencyLimit } from "@/lib/concurrency";
import { withProductionMonitor } from "@/lib/cronMonitor";

export const maxDuration = 300;

const CONCURRENCY_LIMIT = 5;

// Weekday-morning email to each agent: everyone still to call this week
// (Monday = the whole week; each later day = who's left, overdue first) and
// who they've checked off since Monday. Skipped while the agent has emails
// paused (users.emails_paused_until) or once everyone's checked off. Run by
// Vercel Cron every morning (vercel.json); it does nothing on Saturday or
// Sunday in Chicago, and users.last_call_digest_sent_on stops a second send
// on the same day. Agents with no call rhythms set get nothing. Agent-facing
// only: nothing here goes to a client.
export async function GET(request) {
  const providedSecret =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || request.nextUrl.searchParams.get("secret");
  if (!process.env.CRON_SECRET || providedSecret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const origin = `https://${request.headers.get("host")}`;
  const force = request.nextUrl.searchParams.get("force") === "1";

  try {
    const response = await withProductionMonitor("send-call-digest", async () => runCallDigest(origin, force), {
      schedule: { type: "crontab", value: "0 13 * * *" },
      checkinMargin: 90,
      maxRuntime: 10,
    });
    await Sentry.flush(2000);
    return response;
  } catch (err) {
    Sentry.captureException(err);
    await Sentry.flush(2000);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

async function runCallDigest(origin, force) {
  const today = todayCentral();
  if (!isWeekday(today) && !force) return NextResponse.json({ skipped: "Weekend in Chicago." });

  const admin = createAdminClient();
  const { data: agents, error } = await admin
    .from("users")
    .select("id, email, full_name, call_digest_enabled, last_call_digest_sent_on, emails_paused_until")
    .neq("call_digest_enabled", false);
  if (error) throw new Error(error.message);

  const recipients = [];
  for (const agent of agents || []) {
    if (!agent.email || agent.last_call_digest_sent_on === today) continue;
    if (isPaused(agent.emails_paused_until, today)) continue;
    const { data: schedule, error: schedErr } = await admin.rpc("call_schedule", { p_agent: agent.id });
    if (schedErr) throw new Error(schedErr.message);
    if (!schedule?.length) continue; // no rhythms set up: nothing to say
    const week = groupWeek(schedule, today);
    if (!leftThisWeek(week).length) continue; // everyone's checked off: no email
    recipients.push({ agent, week });
  }

  const results = await sendEmailBatch(
    recipients.map(({ agent, week }) =>
      buildAgentEmail({
        to: agent.email,
        subject: buildCallDigestSubject(week, today),
        message: buildCallDigestMessage({ fullName: agent.full_name, week, today, origin }),
      })
    )
  );

  let sent = 0;
  const failed = [];
  await runWithConcurrencyLimit(recipients, CONCURRENCY_LIMIT, async ({ agent }, i) => {
    if (results[i]?.ok) {
      await admin.from("users").update({ last_call_digest_sent_on: today }).eq("id", agent.id);
      sent++;
    } else {
      failed.push({ agentId: agent.id, error: results[i]?.error });
      Sentry.captureException(new Error(results[i]?.error || "call digest send failed"));
    }
  });

  return NextResponse.json({ today, eligible: recipients.length, sent, failed });
}
