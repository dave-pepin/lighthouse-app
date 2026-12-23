"use server";

import { revalidatePath } from "next/cache";
import { withActionErrors } from "@/lib/actionErrors";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayCentral } from "@/lib/callRhythm";
import { normalizeFilters, filtersToRpcArgs, parseBirthday, TAG_TYPES, IMPORT_FIELDS } from "@/lib/contacts";

// Contacts belong to the signed-in agent alone (see add-contacts-migration.sql:
// every policy is agent_id = auth.uid()), so every action here works through
// the ordinary RLS-scoped client and never the admin one.

async function requireAgent() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in.");
  const { data: profile } = await supabase.from("users").select("id").eq("id", user.id).maybeSingle();
  if (!profile) throw new Error("Only agents can manage contacts.");
  return { supabase, userId: user.id };
}

const TEXT_FIELDS = ["first_name", "last_name", "phone", "phone_2", "email", "email_2", "street", "city", "state", "zip", "spouse_name", "kids"];
const DATE_FIELDS = ["closing_date", "anniversary_date", "last_contacted_at"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanContactFields(input) {
  const out = {};
  for (const f of TEXT_FIELDS) {
    const v = typeof input[f] === "string" ? input[f].trim().slice(0, 300) : "";
    out[f] = v || null;
  }
  for (const f of DATE_FIELDS) {
    const v = typeof input[f] === "string" ? input[f].trim() : "";
    if (v && !DATE_RE.test(v)) throw new Error("Dates need to be full dates.");
    out[f] = v || null;
  }
  if (!out.first_name && !out.last_name) throw new Error("Enter a name.");
  if (!out.first_name) {
    out.first_name = out.last_name;
    out.last_name = null;
  }
  for (const f of ["email", "email_2"]) {
    if (out[f] && !EMAIL_RE.test(out[f])) throw new Error("That email address doesn't look right.");
  }
  const bday = String(input.birthday || "").trim();
  const parsed = parseBirthday(bday);
  if (bday && !parsed.birthday_month) throw new Error("Enter the birthday as MM-DD or YYYY-MM-DD.");
  Object.assign(out, parsed);
  // A new closing date with no anniversary set yet becomes the anniversary.
  if (out.closing_date && !out.anniversary_date && input.anniversary_follows_closing) {
    out.anniversary_date = out.closing_date;
  }
  return out;
}

export const saveContact = withActionErrors(async function saveContact(contactId, input) {
  const { supabase, userId } = await requireAgent();
  const fields = cleanContactFields(input || {});
  let id = contactId;
  if (id) {
    const { error } = await supabase.from("contacts").update(fields).eq("id", id);
    if (error) throw new Error("Couldn't save this contact.");
  } else {
    const { data, error } = await supabase
      .from("contacts")
      .insert({ ...fields, agent_id: userId, source: "manual" })
      .select("id")
      .single();
    if (error) throw new Error("Couldn't add this contact.");
    id = data.id;
    for (const name of input.tags || []) {
      await linkTag(supabase, userId, id, name);
    }
  }
  revalidatePath("/contacts");
  revalidatePath(`/contacts/${id}`);
  return { id };
});

export const deleteContact = withActionErrors(async function deleteContact(contactId) {
  const { supabase } = await requireAgent();
  const { error } = await supabase.from("contacts").delete().eq("id", contactId);
  if (error) throw new Error("Couldn't delete this contact.");
  revalidatePath("/contacts");
});

// Batch delete from the Contacts list. RLS limits the delete to the
// caller's own contacts, so ids that aren't theirs are simply skipped.
export const deleteContacts = withActionErrors(async function deleteContacts(ids) {
  const { supabase } = await requireAgent();
  const clean = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => /^[0-9a-f-]{36}$/i.test(String(id))))];
  if (clean.length === 0) throw new Error("Select at least one contact.");
  if (clean.length > 20000) throw new Error("Too many contacts at once.");
  let deleted = 0;
  for (let i = 0; i < clean.length; i += 200) {
    const { data, error } = await supabase.from("contacts").delete().in("id", clean.slice(i, i + 200)).select("id");
    if (error) throw new Error(`Couldn't delete those contacts. ${deleted} were deleted before it stopped.`);
    deleted += data?.length || 0;
  }
  revalidatePath("/contacts", "layout");
  return { deleted };
});

export const markContactedToday = withActionErrors(async function markContactedToday(contactId) {
  const { supabase } = await requireAgent();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
  const { error } = await supabase.from("contacts").update({ last_contacted_at: today }).eq("id", contactId);
  if (error) throw new Error("Couldn't update this contact.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

// ---------------------------------------------------------------- tags

async function getOrCreateTag(supabase, userId, rawName, type = null) {
  const name = String(rawName || "").trim().slice(0, 60);
  if (!name) throw new Error("Enter a tag.");
  const { data: existing } = await supabase.from("contact_tags").select("id, name").ilike("name", name.replace(/[%_\\]/g, "\\$&"));
  const match = (existing || []).find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (match) {
    if (TAG_TYPES.includes(type)) {
      await supabase.from("contact_tags").update({ type }).eq("id", match.id).is("type", null);
    }
    return match.id;
  }
  const { data, error } = await supabase
    .from("contact_tags")
    .insert({ agent_id: userId, name, type: TAG_TYPES.includes(type) ? type : null })
    .select("id")
    .single();
  if (error) throw new Error("Couldn't create that tag.");
  return data.id;
}

async function linkTag(supabase, userId, contactId, name, type = null) {
  const tagId = await getOrCreateTag(supabase, userId, name, type);
  const { error } = await supabase.from("contact_tag_links").upsert({ contact_id: contactId, tag_id: tagId }, { ignoreDuplicates: true });
  if (error) throw new Error("Couldn't add that tag.");
  return tagId;
}

export const addContactTag = withActionErrors(async function addContactTag(contactId, name, type = null) {
  const { supabase, userId } = await requireAgent();
  const tagId = await linkTag(supabase, userId, contactId, name, type);
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
  return { tagId };
});

// One checkbox on the contact page's tag checklist.
export const setContactTag = withActionErrors(async function setContactTag(contactId, tagId, on) {
  const { supabase } = await requireAgent();
  const { error } = on
    ? await supabase.from("contact_tag_links").upsert({ contact_id: contactId, tag_id: tagId }, { ignoreDuplicates: true })
    : await supabase.from("contact_tag_links").delete().eq("contact_id", contactId).eq("tag_id", tagId);
  if (error) throw new Error(on ? "Couldn't add that tag." : "Couldn't remove that tag.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

export const removeContactTag = withActionErrors(async function removeContactTag(contactId, tagId) {
  const { supabase } = await requireAgent();
  const { error } = await supabase.from("contact_tag_links").delete().eq("contact_id", contactId).eq("tag_id", tagId);
  if (error) throw new Error("Couldn't remove that tag.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

// Manage tags: create one or more tags ("Chiefs, Vikings, Packers") without
// putting them on anyone yet. Names that already exist are left as they are.
export const createTags = withActionErrors(async function createTags(rawNames, type = null) {
  const { supabase, userId } = await requireAgent();
  const names = [...new Set(String(rawNames || "").split(",").map((n) => n.trim()).filter(Boolean))];
  if (names.length === 0) throw new Error("Type a tag name first.");
  if (names.length > 50) throw new Error("Add at most 50 tags at a time.");
  for (const name of names) {
    await getOrCreateTag(supabase, userId, name, type);
  }
  revalidatePath("/contacts", "layout");
  return { count: names.length };
});

// Renaming a tag onto a name that already exists merges the two.
export const renameTag = withActionErrors(async function renameTag(tagId, rawName) {
  const { supabase } = await requireAgent();
  const name = String(rawName || "").trim().slice(0, 60);
  if (!name) throw new Error("Enter a name.");
  const { data: all } = await supabase.from("contact_tags").select("id, name");
  const other = (all || []).find((t) => t.id !== tagId && t.name.toLowerCase() === name.toLowerCase());
  if (other) {
    await mergeTagsInternal(supabase, tagId, other.id);
  } else {
    const { error } = await supabase.from("contact_tags").update({ name }).eq("id", tagId);
    if (error) throw new Error("Couldn't rename that tag.");
  }
  revalidatePath("/contacts", "layout");
});

export const setTagType = withActionErrors(async function setTagType(tagId, type) {
  const { supabase } = await requireAgent();
  const { error } = await supabase
    .from("contact_tags")
    .update({ type: TAG_TYPES.includes(type) ? type : null })
    .eq("id", tagId);
  if (error) throw new Error("Couldn't change that tag.");
  revalidatePath("/contacts", "layout");
});

async function mergeTagsInternal(supabase, fromId, intoId) {
  if (fromId === intoId) return;
  const { data: links } = await supabase.from("contact_tag_links").select("contact_id").eq("tag_id", fromId);
  if (links?.length) {
    const { error } = await supabase
      .from("contact_tag_links")
      .upsert(links.map((l) => ({ contact_id: l.contact_id, tag_id: intoId })), { ignoreDuplicates: true });
    if (error) throw new Error("Couldn't merge those tags.");
  }
  const { error } = await supabase.from("contact_tags").delete().eq("id", fromId);
  if (error) throw new Error("Couldn't merge those tags.");
}

export const mergeTags = withActionErrors(async function mergeTags(fromId, intoId) {
  const { supabase } = await requireAgent();
  await mergeTagsInternal(supabase, fromId, intoId);
  revalidatePath("/contacts", "layout");
});

export const deleteTag = withActionErrors(async function deleteTag(tagId) {
  const { supabase } = await requireAgent();
  const { error } = await supabase.from("contact_tags").delete().eq("id", tagId);
  if (error) throw new Error("Couldn't delete that tag.");
  revalidatePath("/contacts", "layout");
});

// ---------------------------------------------------------------- notes

export const addContactNote = withActionErrors(async function addContactNote(contactId, rawBody) {
  const { supabase, userId } = await requireAgent();
  const body = String(rawBody || "").trim().slice(0, 5000);
  if (!body) throw new Error("Write a note first.");
  const { error } = await supabase.from("contact_notes").insert({ contact_id: contactId, agent_id: userId, body });
  if (error) throw new Error("Couldn't save that note.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

export const deleteContactNote = withActionErrors(async function deleteContactNote(noteId, contactId) {
  const { supabase } = await requireAgent();
  const { error } = await supabase.from("contact_notes").delete().eq("id", noteId);
  if (error) throw new Error("Couldn't delete that note.");
  revalidatePath(`/contacts/${contactId}`);
});

// ---------------------------------------------------------------- saved groups

export const saveGroup = withActionErrors(async function saveGroup(rawName, filters) {
  const { supabase, userId } = await requireAgent();
  const name = String(rawName || "").trim().slice(0, 80);
  if (!name) throw new Error("Give the group a name.");
  const { error } = await supabase
    .from("contact_groups")
    .insert({ agent_id: userId, name, filters: normalizeFilters(filters) });
  if (error) throw new Error("Couldn't save that group.");
  revalidatePath("/contacts");
});

export const deleteGroup = withActionErrors(async function deleteGroup(groupId) {
  const { supabase } = await requireAgent();
  const { error } = await supabase.from("contact_groups").delete().eq("id", groupId);
  if (error) throw new Error("Couldn't delete that group.");
  revalidatePath("/contacts");
});

// Every contact matching a filter set (not just the page on screen), for
// "Export CSV" and "Copy emails".
export const listMatchingContacts = withActionErrors(async function listMatchingContacts(filters) {
  const { supabase } = await requireAgent();
  const { data, error } = await supabase.rpc("search_contacts", filtersToRpcArgs(filters, { limit: 20000 }));
  if (error) throw new Error("Couldn't load those contacts.");
  return data?.rows || [];
});

// ---------------------------------------------------------------- import

const MAX_CHUNK = 250;

// One chunk of parsed CSV rows; the browser sends the file in chunks so a
// few thousand rows never hit a single request's size or time limit.
export const importContactsChunk = withActionErrors(async function importContactsChunk(rows) {
  const { supabase } = await requireAgent();
  if (!Array.isArray(rows) || rows.length === 0) return { added: 0, merged: 0, skipped: [] };
  if (rows.length > MAX_CHUNK) throw new Error("Too many rows in one go.");
  const clean = rows.map((r) => {
    const o = { _row: Number(r._row) || null };
    for (const f of IMPORT_FIELDS) {
      if (typeof r[f] === "string" && r[f].trim()) o[f] = r[f].trim().slice(0, 5000);
    }
    return o;
  });
  const { data, error } = await supabase.rpc("import_contacts", { p_rows: clean });
  if (error) throw new Error("The import stopped partway. Try again; rows already imported won't be duplicated.");
  return data;
});

export const finishImport = withActionErrors(async function finishImport() {
  await requireAgent();
  revalidatePath("/contacts", "layout");
});

// ---------------------------------------------------------------- call reminders

function cleanDays(value, { allowZero = false } = {}) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1) || n > 730) throw new Error("Pick how often to call.");
  return n;
}

// A tag's rule, e.g. "sphere: every month". Turning a rule on (or changing
// it) restarts its clock today, so people already overdue are spread over
// the next cycle instead of all coming due at once.
export const setTagCallRhythm = withActionErrors(async function setTagCallRhythm(tagId, days) {
  const { supabase } = await requireAgent();
  const value = cleanDays(days);
  const { error } = await supabase
    .from("contact_tags")
    .update({ call_every_days: value, call_rule_since: value ? todayCentral() : null })
    .eq("id", tagId);
  if (error) throw new Error("Couldn't save that call rule.");
  revalidatePath("/settings");
  revalidatePath("/contacts", "layout");
});

// One contact: null = follow their tags, 0 = no reminders, n = every n days.
export const setContactCallRhythm = withActionErrors(async function setContactCallRhythm(contactId, days) {
  const { supabase } = await requireAgent();
  const value = cleanDays(days, { allowZero: true });
  const { error } = await supabase
    .from("contacts")
    .update({ call_every_days: value, call_rhythm_since: value ? todayCentral() : null })
    .eq("id", contactId);
  if (error) throw new Error("Couldn't save how often to call.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

// "Schedule next call": a one-time call date for this contact (null clears
// it). It replaces their usual rhythm until they're contacted on or after
// that day; then the rhythm carries on.
export const setContactNextCall = withActionErrors(async function setContactNextCall(contactId, date) {
  const { supabase } = await requireAgent();
  const value = date ? String(date).slice(0, 10) : null;
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Pick a date for the call.");
  if (value && value < todayCentral()) throw new Error("Pick today or a later date.");
  const { error } = await supabase.from("contacts").update({ next_call_on: value }).eq("id", contactId);
  if (error) throw new Error("Couldn't schedule that call.");
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/contacts");
});

// The private address of the agent's call calendar. Made on first use;
// "reset" replaces it, so an old copy of the link stops working.
export const getCalendarLink = withActionErrors(async function getCalendarLink(reset = false) {
  const { supabase, userId } = await requireAgent();
  const { data: me } = await supabase.from("users").select("calendar_token").eq("id", userId).maybeSingle();
  let token = me?.calendar_token;
  if (!token || reset) {
    token = crypto.randomUUID();
    const { error } = await createAdminClient().from("users").update({ calendar_token: token }).eq("id", userId);
    if (error) throw new Error("Couldn't make your calendar link.");
  }
  revalidatePath("/settings");
  return { token };
});

// On/off for the weekday call email (app/api/cron/send-call-digest).
export const setCallDigestEnabled = withActionErrors(async function setCallDigestEnabled(enabled) {
  const { userId } = await requireAgent();
  const { error } = await createAdminClient().from("users").update({ call_digest_enabled: enabled === true }).eq("id", userId);
  if (error) throw new Error("Couldn't save that preference.");
  revalidatePath("/settings");
});

// Pause the weekday call email and the Friday anniversary email through a
// date (sick days, vacations); null resumes them now.
export const setEmailsPausedUntil = withActionErrors(async function setEmailsPausedUntil(date) {
  const { userId } = await requireAgent();
  const value = date ? String(date).slice(0, 10) : null;
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Pick the date you'll be back.");
  if (value && value < todayCentral()) throw new Error("Pick a date from today on.");
  const { error } = await createAdminClient().from("users").update({ emails_paused_until: value }).eq("id", userId);
  if (error) throw new Error("Couldn't save that.");
  revalidatePath("/settings");
  revalidatePath("/contacts");
});
