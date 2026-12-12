// Sends invite, rota and timesheet emails for the logged-in business only.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "Time Rogue <hello@timerogue.app>";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";

function corsHeaders(req) {
  const origin = req.headers.get("Origin") || "";
  const allowed = origin === "https://timerogue.app" || origin === "https://www.timerogue.app";
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "https://timerogue.app",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
  };
}

function json(req, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function parseDay(str) {
  const [y, m, d] = String(str).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

function formatLong(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function dayKey(d) {
  return d.toISOString().slice(0, 10);
}

function hoursBetween(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = String(start).split(":").map(Number);
  const [eh, em] = String(end).split(":").map(Number);
  let mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  return mins / 60;
}

function calculateHours(entries) {
  const sorted = [...entries].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  let total = 0;
  let lastIn = null;
  for (const e of sorted) {
    const ts = new Date(e.timestamp);
    if (e.type === "in" || e.type === "break_end") lastIn = ts;
    else if ((e.type === "out" || e.type === "break_start") && lastIn) {
      total += (ts - lastIn) / (1000 * 60 * 60);
      lastIn = null;
    }
  }
  return total;
}

function shiftHtml(name, startDate, endDate, shifts) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const weekStart = parseDay(startDate);
  let totalHours = 0;
  let rows = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart);
    d.setUTCDate(weekStart.getUTCDate() + i);
    const dateStr = dayKey(d);
    const dayShifts = (shifts || []).filter((s) => s.date === dateStr && (s.start_time || s.end_time));
    const hrs = dayShifts.reduce((sum, s) => sum + hoursBetween(s.start_time, s.end_time), 0);
    totalHours += hrs;
    const times = dayShifts.length
      ? dayShifts.map((s) => `<div style="font-size:1.05rem;">${escapeHtml(s.start_time || "")} – ${escapeHtml(s.end_time || "")}</div>`).join("")
        + `<div style="font-size:0.85rem; color:#64748b;">${hrs.toFixed(1)} hrs</div>`
      : '<div style="color:#94a3b8;">Off</div>';
    rows += `<tr>
      <td style="padding:0.75rem 0; border-bottom:1px solid #e2e8f0;">
        <div style="font-size:1.15rem; font-weight:600;">${days[i]}</div>
        <div style="font-size:0.9rem; color:#64748b;">${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</div>
      </td>
      <td style="padding:0.75rem 0; border-bottom:1px solid #e2e8f0; text-align:right;">${times}</td>
    </tr>`;
  }
  return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width:480px; margin:0 auto; color:#1e293b;">
    <h1 style="font-size:1.4rem; margin-bottom:0.25rem;">Your Shifts</h1>
    <p style="color:#64748b; margin-top:0;">${escapeHtml(name)}</p>
    <p style="color:#64748b; margin-top:0;">${formatLong(weekStart)} – ${formatLong(parseDay(endDate))}</p>
    <table style="width:100%; border-collapse:collapse; margin-top:1rem;">${rows}
      <tr>
        <td style="padding:1rem 0; font-weight:600;">Total</td>
        <td style="padding:1rem 0; text-align:right; font-weight:600;">${totalHours.toFixed(1)} hrs</td>
      </tr>
    </table>
    <p style="color:#94a3b8; font-size:0.85rem; margin-top:1.5rem;">Sent from Time Rogue</p>
  </div>`;
}

function shiftText(name, startDate, endDate, shifts) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const weekStart = parseDay(startDate);
  let totalHours = 0;
  const lines = [
    "Your Shifts",
    name,
    `${formatLong(weekStart)} – ${formatLong(parseDay(endDate))}`,
    "",
  ];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart);
    d.setUTCDate(weekStart.getUTCDate() + i);
    const dateStr = dayKey(d);
    const dayShifts = (shifts || []).filter((s) => s.date === dateStr && (s.start_time || s.end_time));
    const hrs = dayShifts.reduce((sum, s) => sum + hoursBetween(s.start_time, s.end_time), 0);
    totalHours += hrs;
    const when = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    if (!dayShifts.length) {
      lines.push(`${days[i]} ${when}: Off`);
    } else {
      dayShifts.forEach((s) => {
        lines.push(`${days[i]} ${when}: ${s.start_time || ""} – ${s.end_time || ""} (${hrs.toFixed(1)} hrs)`);
      });
    }
  }
  lines.push("");
  lines.push(`Total: ${totalHours.toFixed(1)} hrs`);
  lines.push("");
  lines.push("Sent from Time Rogue");
  return lines.join("\n");
}

function londonDate(value) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function timesheetHtml(startIso, endIso, clocks) {
  const sorted = [...(clocks || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const shifts = [];
  let current = null;
  sorted.forEach((entry) => {
    if (entry.type === "in") {
      current = { events: [entry], start: new Date(entry.timestamp) };
      shifts.push(current);
      return;
    }
    if (!current) return;
    current.events.push(entry);
    if (entry.type === "out") current = null;
  });
  const byDate = {};
  shifts.forEach((shift) => {
    if (!shift.events.some((entry) => entry.type === "out")) return;
    const date = londonDate(shift.start);
    if (!byDate[date]) byDate[date] = [];
    byDate[date].push(...shift.events);
  });
  let total = 0;
  let rows = "";
  Object.keys(byDate).sort().forEach((date) => {
    const hrs = Math.round(calculateHours(byDate[date]) * 10) / 10;
    total += hrs;
    const label = new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
    rows += `<tr>
      <td style="padding:0.6rem 0; border-bottom:1px solid #e2e8f0;">${label}</td>
      <td style="padding:0.6rem 0; border-bottom:1px solid #e2e8f0; text-align:right;">${hrs.toFixed(1)} hrs</td>
    </tr>`;
  });
  const startLabel = new Date(startIso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  const endLabel = new Date(endIso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width:480px; margin:0 auto; color:#1e293b;">
    <h1 style="font-size:1.4rem;">Your Hours</h1>
    <p style="color:#64748b;">${startLabel} – ${endLabel}</p>
    <table style="width:100%; border-collapse:collapse; margin-top:1rem;">${rows}
      <tr><td style="padding:0.8rem 0; font-weight:600;">Total</td><td style="padding:0.8rem 0; text-align:right; font-weight:600;">${total.toFixed(1)} hrs</td></tr>
    </table>
    <p style="color:#94a3b8; font-size:0.85rem; margin-top:1.5rem;">Sent from Time Rogue</p>
  </div>`;
}

function timesheetText(startIso, endIso, clocks) {
  const sorted = [...(clocks || [])].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  const shifts = [];
  let current = null;
  sorted.forEach((entry) => {
    if (entry.type === "in") {
      current = { events: [entry], start: new Date(entry.timestamp) };
      shifts.push(current);
      return;
    }
    if (!current) return;
    current.events.push(entry);
    if (entry.type === "out") current = null;
  });
  const byDate = {};
  shifts.forEach((shift) => {
    if (!shift.events.some((entry) => entry.type === "out")) return;
    const date = londonDate(shift.start);
    if (!byDate[date]) byDate[date] = [];
    byDate[date].push(...shift.events);
  });
  const startLabel = new Date(startIso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  const endLabel = new Date(endIso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
  const lines = ["Your Hours", `${startLabel} – ${endLabel}`, ""];
  let total = 0;
  Object.keys(byDate).sort().forEach((date) => {
    const hrs = Math.round(calculateHours(byDate[date]) * 10) / 10;
    total += hrs;
    const label = new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
    lines.push(`${label}: ${hrs.toFixed(1)} hrs`);
  });
  lines.push("");
  lines.push(`Total: ${total.toFixed(1)} hrs`);
  lines.push("");
  lines.push("Sent from Time Rogue");
  return lines.join("\n");
}

async function callerUser(req) {
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
}

async function portalLink(email) {
  const admin = adminClient();
  const redirectTo = "https://timerogue.app";
  const invite = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { redirectTo },
  });
  if (!invite.error && invite.data?.properties?.email_otp) {
    return { otp: invite.data.properties.email_otp, kind: "invite" };
  }
  const recovery = await admin.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo },
  });
  if (recovery.error || !recovery.data?.properties?.email_otp) {
    throw new Error(recovery.error?.message || invite.error?.message || "Could not create a login code");
  }
  return { otp: recovery.data.properties.email_otp, kind: "recovery" };
}

async function sendResend(to, subject, html, text) {
  const payload = { from: FROM_EMAIL, to: [to], subject, html };
  if (text) payload.text = text;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${RESEND_API_KEY}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    const message = data?.message || data?.error || "Email failed";
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: corsHeaders(req) });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders(req) });

  try {
    if (!RESEND_API_KEY) return json(req, { error: "Email is not configured" }, 500);
    const user = await callerUser(req);
    if (!user) return json(req, { error: "Please log in" }, 401);

    const body = await req.json();
    const admin = adminClient();

    if (body.action === "manager-invite") {
      const managerId = body.manager_id;
      if (!managerId) return json(req, { error: "Missing manager" }, 400);
      const { data: row, error: rowError } = await admin
        .from("business_managers")
        .select("id, email, name, owner_id, revoked_at")
        .eq("id", managerId)
        .eq("owner_id", user.id)
        .is("revoked_at", null)
        .maybeSingle();
      if (rowError || !row?.email) return json(req, { error: "Invite not found" }, 403);
      const { data: profile } = await admin
        .from("profiles")
        .select("shop_name")
        .eq("id", user.id)
        .maybeSingle();
      const shop = profile?.shop_name || "a business";
      const who = row.name || "there";
      const html = `
        <div style="font-family:Inter,system-ui,sans-serif;color:#0f172a;max-width:560px;font-size:16px;line-height:1.5;">
          <h1 style="font-size:22px;line-height:1.3;margin:0 0 16px;">You're invited to help run ${escapeHtml(shop)}</h1>
          <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">Hello ${escapeHtml(who)},</p>
          <p style="font-size:16px;line-height:1.5;margin:0 0 16px;"><strong>Don't create a separate business. Use the invite instead.</strong></p>
          <p style="font-size:16px;line-height:1.5;margin:0 0 16px;">You have been invited to help run <strong>${escapeHtml(shop)}</strong>.</p>
          <ol style="font-size:16px;line-height:1.5;margin:0 0 16px;padding-left:24px;">
            <li style="font-size:16px;line-height:1.5;margin:0 0 10px;">Open Time Rogue with the button below.</li>
            <li style="font-size:16px;line-height:1.5;margin:0 0 10px;">Choose Business login.</li>
            <li style="font-size:16px;line-height:1.5;margin:0 0 10px;">If you already have a Time Rogue login with this email, log in. If not, choose Start free and sign up with this exact email: <strong>${escapeHtml(row.email)}</strong>.</li>
            <li style="font-size:16px;line-height:1.5;margin:0 0 10px;">Confirm your email from the message Time Rogue sends you.</li>
            <li style="font-size:16px;line-height:1.5;margin:0 0 10px;">Log in again and press Accept invite.</li>
          </ol>
          <p style="font-size:16px;line-height:1.5;margin:0 0 16px;"><a href="https://timerogue.app" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 16px;border-radius:8px;font-size:16px;line-height:1.5;">Open Time Rogue</a></p>
          <p style="font-size:16px;line-height:1.5;margin:0;">If you can't find this email, check junk or spam.</p>
        </div>`;
      const text = [
        `You're invited to help run ${shop}`,
        "",
        `Hello ${who},`,
        "",
        "Don't create a separate business. Use the invite instead.",
        "",
        `You have been invited to help run ${shop}.`,
        "",
        "1. Open Time Rogue with the button below.",
        "https://timerogue.app",
        "2. Choose Business login.",
        `3. If you already have a Time Rogue login with this email, log in. If not, choose Start free and sign up with this exact email: ${row.email}.`,
        "4. Confirm your email from the message Time Rogue sends you.",
        "5. Log in again and press Accept invite.",
        "",
        "If you can't find this email, check junk or spam.",
      ].join("\n");
      return json(req, await sendResend(row.email, `You're invited to help run ${shop}`, html, text));
    }

    const staffId = body.staff_id;
    if (!staffId) return json(req, { error: "Missing staff_id" }, 400);

    const { data: staff, error: staffError } = await admin
      .from("staff")
      .select("id, name, email, pin, hourly_rate, starter_form_data, owner_id")
      .eq("id", staffId)
      .maybeSingle();
    if (staffError || !staff) return json(req, { error: "Staff member not found" }, 403);

    let allowed = staff.owner_id === user.id;
    if (!allowed) {
      const { data: mgr } = await admin
        .from("business_managers")
        .select("perm_schedule, perm_timesheets")
        .eq("user_id", user.id)
        .eq("owner_id", staff.owner_id)
        .is("revoked_at", null)
        .maybeSingle();
      if (body.action === "shifts") allowed = !!mgr?.perm_schedule;
      else if (body.action === "timesheet") allowed = !!mgr?.perm_timesheets;
    }
    if (!allowed || !staff.email) return json(req, { error: "Staff member not found or has no email" }, 403);

    if (body.action === "portal-invite") {
      const start = staff.starter_form_data?.agreed_start_date || "";
      const rate = staff.starter_form_data?.agreed_pay_rate || staff.hourly_rate || "";
      if (!start || !(parseFloat(String(rate)) > 0)) {
        return json(req, { error: "Set the agreed start date and pay rate before sending the invite." }, 400);
      }
      const setup = await portalLink(String(staff.email).trim());
      const startLabel = new Date(start + "T00:00:00").toLocaleDateString("en-GB");
      const setupUrl = "https://timerogue.app/?portal-setup=1&email=" + encodeURIComponent(String(staff.email).trim()) + "&kind=" + setup.kind;
      const inviteHtml = `
        <div style="font-family:Inter,system-ui,sans-serif;color:#0f172a;max-width:480px;">
          <h2 style="margin:0 0 0.5rem;">Your Time Rogue employee portal</h2>
          <p>Hello ${escapeHtml(staff.name)},</p>
          <p>Your agreed start date is <strong>${escapeHtml(startLabel)}</strong>.</p>
          <p>Your agreed pay rate is <strong>£${escapeHtml(rate)} per hour</strong>.</p>
          <p>Your clock-in code is <strong style="font-size:1.3rem;letter-spacing:0.15em;">${escapeHtml(staff.pin || "not set")}</strong>.</p>
          <p style="color:#64748b;font-size:0.9rem;">This code is not encrypted. Your manager can see it. You can change it in the employee portal.</p>
          <p>Your portal setup code is <strong style="font-size:1.3rem;letter-spacing:0.12em;">${escapeHtml(setup.otp)}</strong>.</p>
          <p style="color:#64748b;font-size:0.85rem;">This setup code expires in 24 hours. Your clock-in code does not expire.</p>
          <p><a href="${setupUrl}" style="display:inline-block;background:#0f172a;color:white;text-decoration:none;padding:0.7rem 1rem;border-radius:8px;">Set portal password</a></p>
          <p style="color:#64748b;font-size:0.85rem;">Enter that code, choose a password, then log in to the member portal. If it has expired, ask your manager to send the invite again.</p>
        </div>`;
      const inviteText = [
        "Your Time Rogue employee portal",
        "",
        `Hello ${staff.name},`,
        "",
        `Your agreed start date is ${startLabel}.`,
        `Your agreed pay rate is £${rate} per hour.`,
        `Your clock-in code is ${staff.pin || "not set"}.`,
        "This code is not encrypted. Your manager can see it. You can change it in the employee portal.",
        `Your portal setup code is ${setup.otp}.`,
        "This setup code expires in 24 hours. Your clock-in code does not expire.",
        "",
        `Set portal password: ${setupUrl}`,
        "",
        "Enter that code, choose a password, then log in to the member portal. If it has expired, ask your manager to send the invite again.",
      ].join("\n");
      const sent = await sendResend(staff.email, "Your Time Rogue employee portal", inviteHtml, inviteText);
      const stamped = await admin
        .from("staff")
        .update({ portal_invited_at: new Date().toISOString() })
        .eq("id", staff.id);
      if (stamped.error) console.error("portal_invited_at", stamped.error.message);
      return json(req, sent);
    }

    if (body.action === "shifts") {
      if (!body.start_date || !body.end_date) return json(req, { error: "Missing dates" }, 400);
      const { data: schedules, error } = await admin
        .from("schedules")
        .select("date, start_time, end_time, name")
        .eq("owner_id", staff.owner_id)
        .eq("name", staff.name)
        .gte("date", body.start_date)
        .lte("date", body.end_date)
        .order("date");
      if (error) throw error;
      const html = shiftHtml(staff.name, body.start_date, body.end_date, schedules || []);
      const text = shiftText(staff.name, body.start_date, body.end_date, schedules || []);
      return json(req, await sendResend(staff.email, `Your shifts – ${formatLong(parseDay(body.start_date))}`, html, text));
    }

    if (body.action === "timesheet") {
      if (!body.start_iso || !body.end_iso) return json(req, { error: "Missing dates" }, 400);
      const { data: clocks, error } = await admin
        .from("clocks")
        .select("timestamp, type")
        .eq("staff_id", staff.id)
        .eq("owner_id", staff.owner_id)
        .gte("timestamp", body.start_iso)
        .lte("timestamp", body.end_iso)
        .order("timestamp");
      if (error) throw error;
      const html = timesheetHtml(body.start_iso, body.end_iso, clocks || []);
      const text = timesheetText(body.start_iso, body.end_iso, clocks || []);
      return json(req, await sendResend(staff.email, "Your hours", html, text));
    }

    return json(req, { error: "Unknown action" }, 400);
  } catch (err) {
    return json(req, { error: err.message || String(err) }, 500);
  }
});
