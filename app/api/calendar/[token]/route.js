import { createAdminClient } from "@/lib/supabase/admin";
import { buildCallsCalendar, todayCentral } from "@/lib/callRhythm";

// The agent's call-reminder calendar, for Apple Calendar (or Google/Outlook)
// to subscribe to: one all-day "Calls due: N" event per day for the next 60
// days. The address holds users.calendar_token, made and reset in Settings;
// anyone with the address can read the names and numbers in it, so it's
// treated like a password and never shown anywhere but the agent's Settings.
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request, { params }) {
  const { token: raw } = await params;
  const token = String(raw || "").replace(/\.ics$/i, "");
  if (!UUID_RE.test(token)) return new Response("Not found", { status: 404 });

  const admin = createAdminClient();
  const { data: agent } = await admin.from("users").select("id, full_name").eq("calendar_token", token).maybeSingle();
  if (!agent) return new Response("Not found", { status: 404 });

  const { data: schedule, error } = await admin.rpc("call_schedule", { p_agent: agent.id });
  if (error) return new Response("Calendar unavailable", { status: 500 });

  const ics = buildCallsCalendar(schedule || [], {
    today: todayCentral(),
    origin: `https://${request.headers.get("host")}`,
    agentName: agent.full_name || "",
  });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="lighthouse-calls.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
