import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const $ = (s) => document.querySelector(s);
const loginView = $("#login-view"), memberView = $("#member-view");
const loginForm = $("#login-form"), loginButton = $("#login-button");
const loginMessage = $("#login-message"), memberMessage = $("#member-message");
const welcomeTitle = $("#welcome-title"), memberStatus = $("#member-status");
const loungeCard = $("#lounge-card"), onlineMembers = $("#online-members");
const onlineCount = $("#online-count"), loungeConnection = $("#lounge-connection");
const adminView = $("#admin-view"), adminMessage = $("#admin-message");
const membersList = $("#members-list");
const configured = typeof SUPABASE_PUBLISHABLE_KEY === "string" && SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_");

let supabase = null, currentProfile = null, currentUserId = null;
let loadingSession = false, loungeChannel = null;

if (configured) supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
else loginMessage.textContent = "Einrichtung fehlt noch: Bitte den Publishable Key in config.js eintragen.";

function showLogin(message = "") {
  loginView.classList.remove("hidden");
  memberView.classList.add("hidden");
  loginMessage.textContent = message;
  currentProfile = null;
  currentUserId = null;
}
function showMember() {
  loginView.classList.add("hidden");
  memberView.classList.remove("hidden");
}
function statusLabel(status) {
  return ({ approved: "Freigeschaltet", pending: "Wartet auf Freigabe", blocked: "Gesperrt" })[status] || status || "Unbekannt";
}
function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("de-DE");
}

function renderOnlineMembers() {
  if (!onlineMembers || !loungeChannel) return;
  const state = loungeChannel.presenceState();
  const byUser = new Map();
  for (const [key, entries] of Object.entries(state)) {
    if (!Array.isArray(entries) || !entries.length) continue;
    const entry = entries[entries.length - 1];
    const id = entry.user_id || key;
    if (id && !byUser.has(id)) byUser.set(id, { id, display_name: entry.display_name || "Mitglied" });
  }
  const people = [...byUser.values()].sort((a, b) => {
    if (a.id === currentUserId) return -1;
    if (b.id === currentUserId) return 1;
    return a.display_name.localeCompare(b.display_name, "de");
  });
  onlineMembers.replaceChildren();
  onlineCount.textContent = String(people.length);
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "online-empty";
    empty.textContent = "Aktuell ist niemand in der Lounge sichtbar.";
    onlineMembers.append(empty);
    return;
  }
  for (const person of people) {
    const item = document.createElement("div");
    item.className = "online-member";
    const avatar = document.createElement("span");
    avatar.className = "online-avatar";
    avatar.textContent = (person.display_name.trim()[0] || "?").toLocaleUpperCase("de");
    const details = document.createElement("div");
    details.className = "online-details";
    const name = document.createElement("strong");
    name.textContent = person.display_name + (person.id === currentUserId ? " (Du)" : "");
    const status = document.createElement("span");
    status.className = "online-member-status";
    status.textContent = "Online";
    details.append(name, status);
    const dot = document.createElement("span");
    dot.className = "online-live-dot";
    dot.setAttribute("aria-label", "Online");
    item.append(avatar, details, dot);
    onlineMembers.append(item);
  }
}

async function stopLoungePresence() {
  const channel = loungeChannel;
  loungeChannel = null;
  if (channel && supabase) {
    try { await channel.untrack(); } catch (_) {}
    await supabase.removeChannel(channel);
  }
  if (onlineMembers) onlineMembers.replaceChildren();
  if (onlineCount) onlineCount.textContent = "0";
  if (loungeConnection) loungeConnection.textContent = "Nicht verbunden";
}

async function startLoungePresence(session, profile) {
  await stopLoungePresence();
  if (!supabase || !session?.user?.id || profile?.status !== "approved") return;
  currentUserId = session.user.id;
  loungeConnection.textContent = "Verbinde …";
  const channel = supabase.channel("sarya-lounge", {
    config: { private: true, presence: { key: session.user.id } }
  });
  loungeChannel = channel;
  channel.on("presence", { event: "sync" }, renderOnlineMembers);
  channel.on("presence", { event: "join" }, renderOnlineMembers);
  channel.on("presence", { event: "leave" }, renderOnlineMembers);
  channel.subscribe(async (status, error) => {
    if (loungeChannel !== channel) return;
    if (status === "SUBSCRIBED") {
      loungeConnection.textContent = "Online";
      const { error: trackError } = await channel.track({
        user_id: session.user.id,
        display_name: profile.display_name || "Mitglied",
        online_at: new Date().toISOString()
      });
      if (trackError) {
        loungeConnection.textContent = "Status nicht verfügbar";
        memberMessage.textContent = `Online-Status konnte nicht aktiviert werden: ${trackError.message}`;
      } else renderOnlineMembers();
    } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
      loungeConnection.textContent = "Verbindung fehlgeschlagen";
      memberMessage.textContent = error?.message
        ? `Lounge-Verbindung fehlgeschlagen: ${error.message}`
        : "Lounge-Verbindung fehlgeschlagen. Bitte Seite neu laden.";
    }
  });
}

function createMemberCard(member) {
  const card = document.createElement("article");
  card.className = "member-card";
  const info = document.createElement("div");
  info.className = "member-info";
  const name = document.createElement("strong");
  name.textContent = member.display_name || "Ohne Anzeigenamen";
  const meta = document.createElement("p");
  meta.className = "member-meta";
  meta.textContent = `${member.role === "admin" ? "Administrator" : "Mitglied"} · ${statusLabel(member.status)} · Seit ${dateLabel(member.created_at)}`;
  info.append(name, meta);
  card.append(info);
  if (member.role === "member") {
    const actions = document.createElement("div");
    actions.className = "member-actions";
    if (member.status === "pending" || member.status === "blocked") {
      const approve = document.createElement("button");
      approve.type = "button";
      approve.className = "small-button";
      approve.textContent = member.status === "pending" ? "Freischalten" : "Wieder freigeben";
      approve.addEventListener("click", () => changeMemberStatus(member.id, "approved", approve));
      actions.append(approve);
    }
    if (member.status === "pending" || member.status === "approved") {
      const block = document.createElement("button");
      block.type = "button";
      block.className = "small-button danger";
      block.textContent = member.status === "pending" ? "Ablehnen" : "Sperren";
      block.addEventListener("click", () => changeMemberStatus(member.id, "blocked", block));
      actions.append(block);
    }
    if (actions.childElementCount) card.append(actions);
  } else {
    const note = document.createElement("span");
    note.className = "admin-tag";
    note.textContent = "Geschützt";
    card.append(note);
  }
  return card;
}

async function loadMembers() {
  if (!supabase || currentProfile?.role !== "admin" || currentProfile?.status !== "approved") return;
  adminMessage.textContent = "Mitglieder werden geladen …";
  membersList.replaceChildren();
  const { data, error } = await supabase.rpc("admin_get_members");
  if (error) {
    adminMessage.textContent = `Mitglieder konnten nicht geladen werden: ${error.message}`;
    return;
  }
  const members = Array.isArray(data?.members) ? data.members : [];
  const maxMembers = Number(data?.max_members ?? 15);
  const approved = Number(data?.approved_count ?? 0);
  $("#approved-count").textContent = String(approved);
  $("#free-count").textContent = String(Math.max(0, maxMembers - approved));
  $("#pending-count").textContent = String(members.filter((m) => m.status === "pending").length);
  if (!members.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Noch keine Mitglieder vorhanden.";
    membersList.append(empty);
  } else for (const member of members) membersList.append(createMemberCard(member));
  adminMessage.textContent = `Mitgliederlimit: ${maxMembers} Personen.`;
}

async function changeMemberStatus(userId, newStatus, button) {
  if (!supabase) return;
  const actionText = newStatus === "approved" ? "freischalten" : "sperren";
  if (!window.confirm(`Möchtest du dieses Mitglied wirklich ${actionText}?`)) return;
  button.disabled = true;
  adminMessage.textContent = "Änderung wird gespeichert …";
  const { error } = await supabase.rpc("admin_set_member_status", {
    target_user_id: userId, new_status: newStatus
  });
  if (error) {
    adminMessage.textContent = `Änderung fehlgeschlagen: ${error.message}`;
    button.disabled = false;
    return;
  }
  adminMessage.textContent = "Mitgliedsstatus wurde aktualisiert.";
  await loadMembers();
}

async function renderSession(session) {
  if (loadingSession) return;
  loadingSession = true;
  try {
    await stopLoungePresence();
    if (!session) { showLogin(); return; }
    showMember();
    memberMessage.textContent = "Profil wird geladen …";
    adminMessage.textContent = "";
    adminView.classList.add("hidden");
    loungeCard.classList.add("hidden");
    const { data: profile, error } = await supabase.from("profiles")
      .select("display_name, role, status").eq("id", session.user.id).single();
    if (error || !profile) {
      currentProfile = null;
      memberStatus.textContent = "Dein Profil konnte nicht geladen werden.";
      memberMessage.textContent = error?.message ?? "Kein Profil gefunden.";
      return;
    }
    currentProfile = profile;
    welcomeTitle.textContent = `Hallo, ${profile.display_name}`;
    if (profile.status === "approved") {
      memberStatus.textContent = profile.role === "admin"
        ? "Administrator · Zugang freigeschaltet" : "Mitglied · Zugang freigeschaltet";
      loungeCard.classList.remove("hidden");
      memberMessage.textContent = "";
      if (profile.role === "admin") {
        adminView.classList.remove("hidden");
        await loadMembers();
      }
      await startLoungePresence(session, profile);
    } else if (profile.status === "pending") {
      memberStatus.textContent = "Deine Registrierung wartet auf die Freigabe durch den Administrator.";
      memberMessage.textContent = "Du kannst die Lounge erst nach der Freischaltung betreten.";
    } else {
      memberStatus.textContent = "Dein Zugang ist derzeit gesperrt.";
      memberMessage.textContent = "Bitte wende dich an den Administrator.";
    }
  } finally { loadingSession = false; }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) {
    loginMessage.textContent = "Bitte zuerst den Publishable Key in config.js eintragen.";
    return;
  }
  loginButton.disabled = true;
  loginButton.textContent = "Anmeldung läuft …";
  loginMessage.textContent = "";
  const email = $("#email").value.trim();
  const password = $("#password").value;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  loginButton.disabled = false;
  loginButton.textContent = "Zur Party";
  if (error) {
    loginMessage.textContent = "Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort prüfen.";
    return;
  }
  await renderSession(data.session);
});
$("#logout-button").addEventListener("click", async () => {
  await stopLoungePresence();
  if (supabase) await supabase.auth.signOut();
  showLogin("Du wurdest abgemeldet.");
});
$("#refresh-members").addEventListener("click", loadMembers);

if (supabase) {
  const { data: { session } } = await supabase.auth.getSession();
  await renderSession(session);
  supabase.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(() => renderSession(session));
  });
}
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
