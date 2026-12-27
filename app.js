import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Room, RoomEvent, Track } from "https://esm.sh/livekit-client@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const $ = (s) => document.querySelector(s);
const loginView = $("#login-view"), memberView = $("#member-view");
const loginForm = $("#login-form"), loginButton = $("#login-button");
const signupForm = $("#signup-form"), signupButton = $("#signup-button");
const loginMessage = $("#login-message"), memberMessage = $("#member-message");
const welcomeTitle = $("#welcome-title"), memberStatus = $("#member-status");
const loungeCard = $("#lounge-card"), onlineMembers = $("#online-members");
const onlineCount = $("#online-count"), loungeConnection = $("#lounge-connection");
const adminView = $("#admin-view"), adminMessage = $("#admin-message");
const membersList = $("#members-list");
const chatView = $("#chat-view"), chatMessages = $("#chat-messages");
const chatMessageForm = $("#chat-message-form"), chatInput = $("#chat-input");
const chatSendButton = $("#chat-send-button"), chatMessageStatus = $("#chat-message-status");
const videoView = $("#video-view"), videoGrid = $("#video-grid");
const videoStatus = $("#video-status"), videoJoinButton = $("#video-join-button");
const videoLeaveButton = $("#video-leave-button"), videoMicButton = $("#video-mic-button");
const videoCameraButton = $("#video-camera-button");

const configured = typeof SUPABASE_PUBLISHABLE_KEY === "string" &&
  SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_");

let supabase = null, currentProfile = null, currentUserId = null;
let loadingSession = false, loungeChannel = null, livekitRoom = null;
let micEnabled = true, cameraEnabled = true;
let cameraFacingMode = "user";
const renderedMessageIds = new Set(), profileNameCache = new Map(), profileAvatarCache = new Map(), videoTiles = new Map();

if (configured) supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
else loginMessage.textContent = "Einrichtung fehlt noch: Bitte den Publishable Key in config.js eintragen.";

function showLogin(message = "") {
  stopLudoRefresh();
  localStorage.removeItem("sarya_ludo_room_id");
  loginView.classList.remove("hidden");
  memberView.classList.add("hidden");
  chatView.classList.add("hidden");
  videoView.classList.add("hidden");
  $("#game-view").classList.add("hidden");
  $("#profile-view")?.classList.add("hidden");
  $("#bottom-nav")?.classList.add("hidden");
  loginMessage.textContent = message;
  currentProfile = null;
  profileNameCache.clear(); profileAvatarCache.clear();
  currentUserId = null;
  renderedMessageIds.clear();
  profileNameCache.clear();
  activePrivateConversationId = null; activePrivatePartner = null; privateRenderedIds.clear();
}
function showMember() {
  loginView.classList.add("hidden");
  memberView.classList.remove("hidden");
}
function setActiveNav(name) {
const showSignupButton = $("#show-signup-button");
const backToLoginButton = $("#back-to-login-button");
showSignupButton.addEventListener("click", () => {
  $("#login-form").classList.add("hidden");
  $("#signup-panel").classList.remove("hidden");
  loginMessage.textContent = "";
});
backToLoginButton.addEventListener("click", () => {
  $("#signup-panel").classList.add("hidden");
  $("#login-form").classList.remove("hidden");
  $("#signup-message").textContent = "";
});
signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) { $("#signup-message").textContent = "Die Datenbankverbindung ist nicht eingerichtet."; return; }
  const displayName = $("#signup-display-name").value.trim();
  const email = $("#signup-email").value.trim();
  const password = $("#signup-password").value;
  const inviteCode = $("#signup-invite-code").value.trim().toUpperCase();
  const status = $("#signup-message");
  if (displayName.length < 2 || displayName.length > 40) { status.textContent = "Der Anzeigename muss zwischen 2 und 40 Zeichen lang sein."; return; }
  if (password.length < 8) { status.textContent = "Das Passwort muss mindestens 8 Zeichen lang sein."; return; }
  signupButton.disabled = true; signupButton.textContent = "Registrierung läuft …"; status.textContent = "";
  try {
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { data: { display_name: displayName, invite_code: inviteCode } }
    });
    if (error) throw error;
    if (data.session) {
      status.textContent = "Konto erstellt. Bitte bestätige deine E-Mail-Adresse und melde dich anschließend an.";
    } else {
      status.textContent = "Registrierung gestartet. Bitte bestätige den Link in deiner E-Mail. Danach kannst du dich anmelden; deine Freigabe steht noch aus.";
    }
    signupForm.reset();
  } catch (error) {
    const msg = String(error?.message || "");
    status.textContent = /invite|einladung|code/i.test(msg)
      ? "Der Einladungscode ist ungültig oder wurde bereits verwendet."
      : `Registrierung fehlgeschlagen: ${msg || "Bitte Eingaben prüfen."}`;
  } finally {
    signupButton.disabled = false; signupButton.textContent = "Konto erstellen";
  }
});

document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.nav === name;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}
function hideMemberSections() {
  adminView.classList.add("hidden");
  loungeCard.classList.add("hidden");
  chatView.classList.add("hidden");
  videoView.classList.add("hidden");
  gameView.classList.add("hidden");
  $("#ludo-view")?.classList.add("hidden");
  $("#profile-view").classList.add("hidden");
}
function showProfile() {
  stopLudoRefresh();
  hideMemberSections();
  $("#profile-view").classList.remove("hidden");
  $("#profile-name-input").value = currentProfile?.display_name || "";
  $("#profile-member-status").textContent = statusLabel(currentProfile?.status);
  renderProfileAvatar(currentProfile?.avatar_path || null);
  $("#open-admin-button").classList.toggle("hidden", currentProfile?.role !== "admin" || currentProfile?.status !== "approved");
  setActiveNav("profile");
}
function showAdminView() {
  if (currentProfile?.role !== "admin" || currentProfile?.status !== "approved") return;
  hideMemberSections();
  adminView.classList.remove("hidden");
  setActiveNav("profile");
  loadMembers();
}
function showLounge() {
  stopLudoRefresh();
  hideMemberSections();
  loungeCard.classList.remove("hidden");
  setActiveNav("home");
}
function showChat() {
  stopLudoRefresh();
  hideMemberSections();
  chatView.classList.remove("hidden");
  setActiveNav("chat");
  setMessageMode("group");
  loadChatMessages();
}
function showVideo() {
  stopLudoRefresh();
  hideMemberSections();
  videoView.classList.remove("hidden");
}
function statusLabel(status) {
  return ({ approved: "Freigeschaltet", pending: "Wartet auf Freigabe", blocked: "Gesperrt" })[status] || status || "Unbekannt";
}
function dateLabel(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("de-DE");
}
function timeLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

function renderProfileAvatar(path) {
  const image = $("#profile-avatar-preview");
  const placeholder = $("#profile-avatar-placeholder");
  if (!image || !placeholder) return;
  if (!path || !supabase) {
    image.removeAttribute("src");
    image.classList.add("hidden");
    placeholder.classList.remove("hidden");
    return;
  }
  const { data } = supabase.storage.from("profile-avatars").getPublicUrl(path);
  image.src = `${data.publicUrl}${data.publicUrl.includes("?") ? "&" : "?"}v=${Date.now()}`;
  image.classList.remove("hidden");
  placeholder.classList.add("hidden");
  image.onerror = () => {
    image.removeAttribute("src");
    image.classList.add("hidden");
    placeholder.classList.remove("hidden");
  };
}


async function saveProfileChanges() {
  const button = $("#save-profile-button");
  const status = $("#profile-edit-status");
  const nameInput = $("#profile-name-input");
  const avatarInput = $("#profile-avatar-input");
  const displayName = nameInput.value.trim();
  const file = avatarInput.files?.[0] || null;

  if (!supabase || !currentUserId || !currentProfile) {
    status.textContent = "Du bist nicht angemeldet.";
    return;
  }
  if (displayName.length < 2 || displayName.length > 40) {
    status.textContent = "Der Anzeigename muss zwischen 2 und 40 Zeichen lang sein.";
    return;
  }
  if (file && !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
    status.textContent = "Bitte wähle eine JPG-, PNG-, WEBP- oder GIF-Datei aus.";
    return;
  }
  if (file && file.size > 5 * 1024 * 1024) {
    status.textContent = "Das Profilbild darf maximal 5 MB groß sein.";
    return;
  }

  button.disabled = true;
  status.textContent = "Profil wird gespeichert …";
  let newAvatarPath = currentProfile.avatar_path || null;
  try {
    if (file) {
      const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" })[file.type];
      const path = `${currentUserId}/avatar.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("profile-avatars")
        .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      newAvatarPath = path;
    }

    const { data, error } = await supabase.from("profiles")
      .update({ display_name: displayName, avatar_path: newAvatarPath })
      .eq("id", currentUserId)
      .select("display_name, role, status, avatar_path")
      .single();
    if (error) throw error;

    currentProfile = data;
    welcomeTitle.textContent = `Hallo, ${data.display_name}`;
    profileNameCache.set(currentUserId, data.display_name);
    profileAvatarCache.set(currentUserId, data.avatar_path || null);
    if (loungeChannel) {
      await loungeChannel.track({ user_id: currentUserId, display_name: data.display_name || "Mitglied", avatar_path: data.avatar_path || null, online_at: new Date().toISOString() });
    }
    renderProfileAvatar(data.avatar_path);
    avatarInput.value = "";
    status.textContent = "Dein Profil wurde gespeichert.";
  } catch (error) {
    console.error("SARYA profile update failed:", error);
    status.textContent = `Speichern fehlgeschlagen: ${error?.message || "Bitte erneut versuchen."}`;
  } finally {
    button.disabled = false;
  }
}


function avatarPublicUrl(path) {
  if (!path || !supabase) return "";
  const { data } = supabase.storage.from("profile-avatars").getPublicUrl(path);
  return data?.publicUrl || "";
}

function setAvatarElement(element, path, initials) {
  const url = avatarPublicUrl(path);
  element.replaceChildren();
  if (url) {
    const img = document.createElement("img");
    img.src = url; img.alt = "Profilbild"; img.loading = "lazy";
    img.onerror = () => { element.replaceChildren(document.createTextNode(initials || "M")); };
    element.append(img);
  } else element.textContent = initials || "M";
}

async function getSenderProfile(userId) {
  if (userId === currentUserId && currentProfile) return currentProfile;
  if (profileNameCache.has(userId)) return { display_name: profileNameCache.get(userId), avatar_path: profileAvatarCache.get(userId) || null };
  const { data, error } = await supabase.from("profiles").select("display_name, avatar_path").eq("id", userId).maybeSingle();
  const profile = !error && data ? data : { display_name: "Mitglied", avatar_path: null };
  profileNameCache.set(userId, profile.display_name || "Mitglied");
  profileAvatarCache.set(userId, profile.avatar_path || null);
  return profile;
}


function renderOnlineMembers() {
  if (!onlineMembers || !loungeChannel) return;
  const byUser = new Map();
  for (const [key, entries] of Object.entries(loungeChannel.presenceState())) {
    if (!Array.isArray(entries) || !entries.length) continue;
    const entry = entries[entries.length - 1], id = entry.user_id || key;
    if (id && !byUser.has(id)) byUser.set(id, { id, display_name: entry.display_name || "Mitglied", avatar_path: entry.avatar_path || null });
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
    const item = document.createElement("div"), avatar = document.createElement("span");
    item.className = "online-member"; avatar.className = "online-avatar";
    setAvatarElement(avatar, person.avatar_path, (person.display_name.trim()[0] || "?").toLocaleUpperCase("de"));
    const details = document.createElement("div"), name = document.createElement("strong");
    details.className = "online-details";
    name.textContent = person.display_name + (person.id === currentUserId ? " (Du)" : "");
    const status = document.createElement("span");
    status.className = "online-member-status"; status.textContent = "Online";
    details.append(name, status);
    const dot = document.createElement("span");
    dot.className = "online-live-dot"; dot.setAttribute("aria-label", "Online");
    item.append(avatar, details, dot); onlineMembers.append(item);
  }
}
async function stopLoungePresence() {
  await stopPrivateRealtime();
  const channel = loungeChannel; loungeChannel = null;
  if (channel && supabase) {
    try { await channel.untrack(); } catch (_) {}
    await supabase.removeChannel(channel);
  }
  onlineMembers?.replaceChildren();
  if (onlineCount) onlineCount.textContent = "0";
  if (loungeConnection) loungeConnection.textContent = "Nicht verbunden";
  chatMessages?.replaceChildren();
  renderedMessageIds.clear();
}
function renderChatMessage(message, senderName, avatarPath = null) {
  if (!chatMessages || renderedMessageIds.has(String(message.id))) return;
  renderedMessageIds.add(String(message.id));
  const row = document.createElement("article"), bubble = document.createElement("div");
  row.className = message.sender_id === currentUserId ? "chat-message own" : "chat-message";
  bubble.className = "chat-bubble";
  const avatar = document.createElement("span"); avatar.className = "chat-message-avatar";
  setAvatarElement(avatar, avatarPath, privateInitials(senderName));
  const content = document.createElement("div"); content.className = "chat-message-content";

  const sender = document.createElement("strong");
  sender.className = "chat-sender";
  sender.textContent = message.sender_id === currentUserId ? `${senderName} (Du)` : senderName;
  const body = document.createElement("p");
  body.className = "chat-body"; body.textContent = message.body;
  const time = document.createElement("time");
  time.className = "chat-time"; time.dateTime = message.created_at; time.textContent = timeLabel(message.created_at);
  bubble.append(sender, body, time); content.append(bubble); row.append(avatar, content); chatMessages.append(row);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}
async function getSenderName(userId) { return (await getSenderProfile(userId)).display_name || "Mitglied"; }
async function displayIncomingMessage(message) {
  if (!message || renderedMessageIds.has(String(message.id))) return;
  const profile = await getSenderProfile(message.sender_id);
  renderChatMessage(message, profile.display_name, profile.avatar_path);
}
async function loadChatMessages() {
  if (!supabase || !currentUserId || !chatMessages) return;
  chatMessageStatus.textContent = "Nachrichten werden geladen …";
  chatMessages.replaceChildren(); renderedMessageIds.clear();
  const { data, error } = await supabase.from("lounge_messages")
    .select("id, sender_id, body, created_at").order("created_at", { ascending: false }).limit(100);
  if (error) { chatMessageStatus.textContent = `Chat konnte nicht geladen werden: ${error.message}`; return; }
  const messages = (data || []).slice().reverse();
  const senderIds = [...new Set(messages.map((m) => m.sender_id))];
  if (senderIds.length) {
    const { data: profiles } = await supabase.from("profiles") .select("id, display_name, avatar_path").in("id", senderIds);
    for (const profile of profiles || []) { profileNameCache.set(profile.id, profile.display_name || "Mitglied"); profileAvatarCache.set(profile.id, profile.avatar_path || null); }
  }
  for (const message of messages) renderChatMessage(message, profileNameCache.get(message.sender_id) || "Mitglied", profileAvatarCache.get(message.sender_id) || null);
  chatMessageStatus.textContent = messages.length ? "Die letzten 100 Nachrichten werden angezeigt." : "Noch keine Nachrichten. Schreibe die erste Nachricht!";
  if (!$("#group-chat-panel").classList.contains("hidden")) await markGroupChatRead();
  else await refreshUnreadCounters();
}
async function sendChatMessage(event) {
  event.preventDefault();
  if (!supabase || !currentUserId) return;
  const body = chatInput.value.trim();
  if (!body) return;
  if (body.length > 1000) { chatMessageStatus.textContent = "Eine Nachricht darf höchstens 1.000 Zeichen enthalten."; return; }
  chatSendButton.disabled = true; chatMessageStatus.textContent = "Nachricht wird gesendet …";
  const { data, error } = await supabase.from("lounge_messages")
    .insert({ sender_id: currentUserId, body }).select("id, sender_id, body, created_at").single();
  chatSendButton.disabled = false;
  if (error) { chatMessageStatus.textContent = `Nachricht konnte nicht gesendet werden: ${error.message}`; return; }
  chatInput.value = ""; chatMessageStatus.textContent = "";
  await displayIncomingMessage(data); chatInput.focus();
}

/* SARYA private 1:1 messages. Database tables and RLS are created by the companion SQL file. */
let approvedMembers = [];
let privateConversations = [];
let activePrivateConversationId = null;
let activePrivatePartner = null;
let privateRealtimeChannel = null;

let privateRenderedIds = new Set();
let unreadRefreshRunning = false;
let unreadRefreshQueued = false;

function setUnreadBadge(id, count) {
  const badge = document.getElementById(id);
  if (!badge) return;
  const value = Math.max(0, Number(count) || 0);
  badge.textContent = value > 99 ? "99+" : String(value);
  badge.classList.toggle("hidden", value === 0);
  badge.setAttribute("aria-label", `${value} ungelesene Nachrichten`);
}

async function markGroupChatRead() {
  if (!supabase || !currentUserId) return;
  const { error } = await supabase.from("lounge_message_reads").upsert({
    user_id: currentUserId,
    last_read_at: new Date().toISOString()
  }, { onConflict: "user_id" });
  if (error) {
    console.warn("SARYA Gruppenchat-Lesestatus konnte nicht gespeichert werden:", error.message);
    return;
  }
  setUnreadBadge("group-tab-unread", 0);
  await refreshUnreadCounters();
}

async function refreshUnreadCounters() {
  if (!supabase || !currentUserId) return;
  if (unreadRefreshRunning) { unreadRefreshQueued = true; return; }
  unreadRefreshRunning = true;
  try {
    const { data: groupRead, error: groupReadError } = await supabase
      .from("lounge_message_reads").select("last_read_at")
      .eq("user_id", currentUserId).maybeSingle();
    if (groupReadError) throw groupReadError;

    let groupQuery = supabase.from("lounge_messages")
      .select("id", { count: "exact", head: true })
      .neq("sender_id", currentUserId);
    if (groupRead?.last_read_at) groupQuery = groupQuery.gt("created_at", groupRead.last_read_at);
    const { count: groupCount, error: groupCountError } = await groupQuery;
    if (groupCountError) throw groupCountError;

    const { data: conversations, error: conversationsError } = await supabase
      .from("private_conversations")
      .select("id");
    if (conversationsError) throw conversationsError;

    let privateCount = 0;
    const ids = (conversations || []).map(item => item.id);
    if (ids.length) {
      const { data: reads, error: readsError } = await supabase
        .from("private_conversation_reads")
        .select("conversation_id,last_read_at")
        .eq("user_id", currentUserId).in("conversation_id", ids);
      if (readsError) throw readsError;
      const readMap = new Map((reads || []).map(item => [item.conversation_id, item.last_read_at]));
      for (const conversationId of ids) {
        let query = supabase.from("private_messages")
          .select("id", { count: "exact", head: true })
          .eq("conversation_id", conversationId)
          .neq("sender_id", currentUserId);
        const readAt = readMap.get(conversationId);
        if (readAt) query = query.gt("created_at", readAt);
        const { count, error } = await query;
        if (error) throw error;
        privateCount += Number(count || 0);
      }
    }

    const group = Number(groupCount || 0);
    setUnreadBadge("group-tab-unread", group);
    setUnreadBadge("private-tab-unread", privateCount);
    setUnreadBadge("chat-nav-unread", group + privateCount);
  } catch (error) {
    console.warn("SARYA Ungelesen-Zähler konnten nicht aktualisiert werden:", error.message);
  } finally {
    unreadRefreshRunning = false;
    if (unreadRefreshQueued) {
      unreadRefreshQueued = false;
      refreshUnreadCounters();
    }
  }
}


function setMessageMode(mode) {
  const group = mode === "group";
  $("#group-chat-tab").classList.toggle("active", group);
  $("#private-chat-tab").classList.toggle("active", !group);
  $("#group-chat-tab").setAttribute("aria-selected", String(group));
  $("#private-chat-tab").setAttribute("aria-selected", String(!group));
  $("#group-chat-panel").classList.toggle("hidden", !group);
  $("#private-chat-panel").classList.toggle("hidden", group);
  if (!group) loadPrivateInbox();
}
function renderPrivateMessage(message, senderName, avatarPath = null) {
  if (!message || privateRenderedIds.has(String(message.id))) return;
  privateRenderedIds.add(String(message.id));
  const row = document.createElement("article"), bubble = document.createElement("div");
  row.className = message.sender_id === currentUserId ? "chat-message own" : "chat-message";
  bubble.className = "chat-bubble";
  const sender = document.createElement("strong");
  sender.className = "chat-sender";
  sender.textContent = message.sender_id === currentUserId ? `${senderName} (Du)` : senderName;
  const body = document.createElement("p");
  body.className = "chat-body"; body.textContent = message.body;
  const time = document.createElement("time");
  time.className = "chat-time"; time.dateTime = message.created_at; time.textContent = timeLabel(message.created_at);
  bubble.append(sender, body, time); content.append(bubble); row.append(avatar, content); $("#private-messages").append(row);
  $("#private-messages").scrollTop = $("#private-messages").scrollHeight;
}
async function loadApprovedMembers() {
  const box = $("#member-search-results");
  const { data, error } = await supabase.from("profiles")
    .select("id, display_name, avatar_path").eq("status", "approved").order("display_name");
  if (error) { box.innerHTML = ""; const p = document.createElement("p"); p.className = "muted"; p.textContent = `Mitglieder konnten nicht geladen werden: ${error.message}`; box.append(p); return; }
  approvedMembers = (data || []).filter(p => p.id !== currentUserId);
  renderMemberSearch();
}
function renderMemberSearch() {
  const box = $("#member-search-results"), term = $("#member-search").value.trim().toLocaleLowerCase("de");
  box.replaceChildren();
  const matches = approvedMembers.filter(p => (p.display_name || "").toLocaleLowerCase("de").includes(term)).slice(0, 30);
  if (!matches.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = term ? "Kein freigeschaltetes Mitglied gefunden." : "Keine weiteren freigeschalteten Mitglieder."; box.append(p); return; }
  for (const person of matches) box.append(makePrivatePersonButton(person, "Neue private Nachricht starten"));
}
function privateInitials(displayName) {
  const parts = (displayName || "Mitglied").trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0]?.[0] || "M"))
    .toLocaleUpperCase("de");
}
function privateActivityLabel(value) {
  if (!value) return "";
  const date = new Date(value), now = new Date();
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay) return timeLabel(value);
  if (date.toDateString() === yesterday.toDateString()) return `Gestern · ${timeLabel(value)}`;
  return `${date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} · ${timeLabel(value)}`;
}
function makePrivatePersonButton(person, subtitle, unread = 0, conversationId = null, lastActivity = null) {
  const button = document.createElement("button"); button.type = "button"; button.className = "private-person";
  const avatar = document.createElement("span"); avatar.className = "private-avatar"; setAvatarElement(avatar, person.avatar_path, privateInitials(person.display_name));
  const copy = document.createElement("span"); copy.className = "private-person-copy";
  const heading = document.createElement("span"); heading.className = "private-person-heading";
  const name = document.createElement("strong"); name.textContent = person.display_name || "Mitglied";
  heading.append(name);
  if (lastActivity) {
    const activity = document.createElement("time"); activity.className = "private-activity";
    activity.dateTime = lastActivity; activity.textContent = privateActivityLabel(lastActivity); heading.append(activity);
  }
  const detail = document.createElement("span"); detail.className = "private-preview"; detail.textContent = subtitle;
  copy.append(heading, detail); button.append(avatar, copy);
  if (unread > 0) { const badge = document.createElement("span"); badge.className = "private-unread"; badge.textContent = unread > 99 ? "99+" : String(unread); button.append(badge); }
  button.addEventListener("click", () => openPrivateConversation(person, conversationId));
  return button;
}
function pairFor(otherId) {
  return [currentUserId, otherId].sort((a,b) => a.localeCompare(b));
}
async function getOrCreatePrivateConversation(person) {
  const [a, b] = pairFor(person.id);
  const { data: existing, error: findError } = await supabase.from("private_conversations")
    .select("id, participant_a, participant_b, created_at").eq("participant_a", a).eq("participant_b", b).maybeSingle();
  if (findError) throw findError;
  if (existing) return existing;
  const { data, error } = await supabase.from("private_conversations")
    .insert({ participant_a: a, participant_b: b }).select("id, participant_a, participant_b, created_at").single();
  if (error) {
    // A concurrent first message may have created the unique pair. Re-read it.
    const { data: raced, error: racedError } = await supabase.from("private_conversations")
      .select("id, participant_a, participant_b, created_at").eq("participant_a", a).eq("participant_b", b).maybeSingle();
    if (racedError || !raced) throw error;
    return raced;
  }
  return data;
}
async function markPrivateConversationRead(conversationId) {
  const { error } = await supabase.from("private_conversation_reads").upsert({
    conversation_id: conversationId, user_id: currentUserId, last_read_at: new Date().toISOString()
  }, { onConflict: "conversation_id,user_id" });
  if (error) console.warn("SARYA Lesestatus konnte nicht gespeichert werden:", error.message);
  else await refreshUnreadCounters();
}
async function loadPrivateInbox() {
  if (!supabase || !currentUserId) return;
  const list = $("#private-conversation-list"), status = $("#private-list-status");
  status.textContent = "Unterhaltungen werden geladen …";
  await loadApprovedMembers();
  const { data: conversations, error } = await supabase.from("private_conversations")
    .select("id, participant_a, participant_b, created_at").order("created_at", { ascending: false });
  if (error) { status.textContent = `Unterhaltungen konnten nicht geladen werden: ${error.message}`; return; }
  privateConversations = conversations || [];
  list.replaceChildren();
  if (!privateConversations.length) {
    const p = document.createElement("p"); p.className = "muted"; p.textContent = "Noch keine privaten Unterhaltungen. Suche oben ein Mitglied, um zu schreiben."; list.append(p);
    status.textContent = ""; return;
  }
  const ids = privateConversations.map(c => c.id);
  const { data: reads } = await supabase.from("private_conversation_reads").select("conversation_id,last_read_at").eq("user_id", currentUserId).in("conversation_id", ids);
  const readMap = new Map((reads || []).map(r => [r.conversation_id, r.last_read_at]));
  const { data: messages, error: msgError } = await supabase.from("private_messages")
    .select("id, conversation_id, sender_id, body, created_at").in("conversation_id", ids)
    .order("created_at", { ascending: false }).limit(500);
  if (msgError) { status.textContent = `Nachrichtenübersicht konnte nicht geladen werden: ${msgError.message}`; return; }
  const latest = new Map(), unread = new Map();
  for (const message of messages || []) {
    if (!latest.has(message.conversation_id)) latest.set(message.conversation_id, message);
    const readAt = readMap.get(message.conversation_id);
    if (message.sender_id !== currentUserId && (!readAt || new Date(message.created_at) > new Date(readAt)))
      unread.set(message.conversation_id, (unread.get(message.conversation_id) || 0) + 1);
  }
  const inboxRows = privateConversations.map(conversation => {
    const partnerId = conversation.participant_a === currentUserId ? conversation.participant_b : conversation.participant_a;
    const person = approvedMembers.find(p => p.id === partnerId);
    const last = latest.get(conversation.id);
    return { conversation, person, last };
  }).filter(row => row.person).sort((a, b) => {
    const aTime = new Date(a.last?.created_at || a.conversation.created_at).getTime();
    const bTime = new Date(b.last?.created_at || b.conversation.created_at).getTime();
    return bTime - aTime;
  });
  for (const { conversation, person, last } of inboxRows) {
    const subtitle = last
      ? `${last.sender_id === currentUserId ? "Du: " : ""}${last.body.slice(0, 90)}${last.body.length > 90 ? "…" : ""}`
      : "Noch keine Nachrichten";
    const button = makePrivatePersonButton(person, subtitle, unread.get(conversation.id) || 0,
      conversation.id, last?.created_at || conversation.created_at);
    list.append(button);
  }
  status.textContent = "";
  await refreshUnreadCounters();
}
async function stopPrivateRealtime() {
  const channel = privateRealtimeChannel; privateRealtimeChannel = null;
  if (channel && supabase) await supabase.removeChannel(channel);
}
async function openPrivateConversation(person, knownId = null) {
  const status = $("#private-thread-status");
  status.textContent = "Unterhaltung wird geöffnet …";
  try {
    const conversation = knownId ? privateConversations.find(c => c.id === knownId) : await getOrCreatePrivateConversation(person);
    if (!conversation) throw new Error("Unterhaltung nicht gefunden.");
    activePrivateConversationId = conversation.id; activePrivatePartner = person;
    $("#private-thread-name").textContent = person.display_name || "Mitglied";
    $("#private-inbox-panel").classList.add("hidden");
    $("#private-thread-panel").classList.remove("hidden");
    $("#private-messages").replaceChildren(); privateRenderedIds.clear();
    const { data, error } = await supabase.from("private_messages")
      .select("id, conversation_id, sender_id, body, created_at").eq("conversation_id", conversation.id)
      .order("created_at", { ascending: true }).limit(300);
    if (error) throw error;
    for (const message of data || []) renderPrivateMessage(message,
      message.sender_id === currentUserId ? currentProfile.display_name : person.display_name,
      message.sender_id === currentUserId ? currentProfile.avatar_path : person.avatar_path);
    await markPrivateConversationRead(conversation.id);
    await stopPrivateRealtime();
    const channel = supabase.channel(`sarya-private-${conversation.id}`);
    privateRealtimeChannel = channel;
    channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "private_messages", filter: `conversation_id=eq.${conversation.id}` }, async payload => {
      if (privateRealtimeChannel !== channel || !payload.new) return;
      renderPrivateMessage(payload.new, payload.new.sender_id === currentUserId ? currentProfile.display_name : person.display_name,
        payload.new.sender_id === currentUserId ? currentProfile.avatar_path : person.avatar_path);
      if (payload.new.sender_id !== currentUserId) await markPrivateConversationRead(conversation.id);
    });
    channel.subscribe((state) => {
      if (privateRealtimeChannel === channel && state === "CHANNEL_ERROR") status.textContent = "Echtzeitverbindung fehlgeschlagen. Nachrichten können nach erneutem Öffnen geladen werden.";
    });
    status.textContent = "";
  } catch (error) {
    status.textContent = `Private Unterhaltung konnte nicht geöffnet werden: ${error.message}`;
  }
}
async function sendPrivateMessage(event) {
  event.preventDefault();

  const status = $("#private-thread-status");
  const input = $("#private-message-input");
  const button = $("#private-send-button");

  if (!supabase) {
    status.textContent = "Keine Verbindung zur Nachrichten-Datenbank. Bitte App neu laden.";
    return;
  }
  if (!currentUserId) {
    status.textContent = "Deine Anmeldung ist nicht mehr aktiv. Bitte melde dich erneut an.";
    return;
  }
  if (!activePrivateConversationId) {
    status.textContent = "Keine aktive Unterhaltung ausgewählt. Bitte öffne den Chat erneut.";
    return;
  }

  const body = input.value.trim();
  if (!body) {
    status.textContent = "Bitte gib zuerst eine Nachricht ein.";
    return;
  }
  if (body.length > 1000) {
    status.textContent = "Eine Nachricht darf höchstens 1.000 Zeichen enthalten.";
    return;
  }

  button.disabled = true;
  status.textContent = "Nachricht wird gesendet …";

  try {
    const { data, error } = await supabase.from("private_messages")
      .insert({
        conversation_id: activePrivateConversationId,
        sender_id: currentUserId,
        body
      })
      .select("id, conversation_id, sender_id, body, created_at")
      .single();

    if (error) {
      console.error("SARYA private message insert failed:", error);
      status.textContent = `Nachricht konnte nicht gesendet werden: ${error.message || "Unbekannter Datenbankfehler"}`;
      return;
    }
    if (!data) {
      status.textContent = "Der Server hat den Versand nicht bestätigt. Bitte Unterhaltung neu öffnen.";
      return;
    }

    input.value = "";
    renderPrivateMessage(data, currentProfile?.display_name || "Du");
    await markPrivateConversationRead(activePrivateConversationId);
    status.textContent = "Nachricht gesendet.";
    input.focus();
  } catch (error) {
    console.error("SARYA private message unexpected error:", error);
    status.textContent = `Versand fehlgeschlagen: ${error?.message || String(error)}`;
  } finally {
    button.disabled = false;
  }
}
async function closePrivateConversation() {
  await stopPrivateRealtime();
  activePrivateConversationId = null; activePrivatePartner = null;
  $("#private-thread-panel").classList.add("hidden");
  $("#private-inbox-panel").classList.remove("hidden");
  await loadPrivateInbox();
}

async function startLoungePresence(session, profile) {
  await stopLoungePresence();
  if (!supabase || !session?.user?.id || profile?.status !== "approved") return;
  currentUserId = session.user.id;
  profileNameCache.set(currentUserId, profile.display_name || "Mitglied");
  profileAvatarCache.set(currentUserId, profile.avatar_path || null);
  loungeConnection.textContent = "Verbinde …";
  const channel = supabase.channel("sarya-lounge", { config: { private: true, presence: { key: session.user.id } } });
  loungeChannel = channel;
  channel.on("presence", { event: "sync" }, renderOnlineMembers);
  channel.on("presence", { event: "join" }, renderOnlineMembers);
  channel.on("presence", { event: "leave" }, renderOnlineMembers);
  channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "lounge_messages" }, async (payload) => {
    if (!payload.new) return;
    displayIncomingMessage(payload.new);
    if (!chatView.classList.contains("hidden") && !$("#group-chat-panel").classList.contains("hidden")) {
      await markGroupChatRead();
    } else {
      await refreshUnreadCounters();
    }
  });
  channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "private_messages" }, async (payload) => {
    if (payload.new?.sender_id !== currentUserId) await refreshUnreadCounters();
  });
  channel.subscribe(async (status, error) => {
    if (loungeChannel !== channel) return;
    if (status === "SUBSCRIBED") {
      loungeConnection.textContent = "Online";
      const { error: trackError } = await channel.track({
        user_id: session.user.id, display_name: profile.display_name || "Mitglied", avatar_path: profile.avatar_path || null,
        online_at: new Date().toISOString()
      });
      if (trackError) {
        loungeConnection.textContent = "Status nicht verfügbar";
        memberMessage.textContent = `Online-Status konnte nicht aktiviert werden: ${trackError.message}`;
      } else renderOnlineMembers();
    } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
      loungeConnection.textContent = "Verbindung fehlgeschlagen";
      memberMessage.textContent = error?.message ? `Lounge-Verbindung fehlgeschlagen: ${error.message}` : "Lounge-Verbindung fehlgeschlagen. Bitte Seite neu laden.";
    }
  });
}
function createMemberCard(member) {
  const card = document.createElement("article"), info = document.createElement("div");
  card.className = "member-card"; info.className = "member-info";
  const name = document.createElement("strong"); name.textContent = member.display_name || "Ohne Anzeigenamen";
  const meta = document.createElement("p"); meta.className = "member-meta";
  meta.textContent = `${member.role === "admin" ? "Administrator" : "Mitglied"} · ${statusLabel(member.status)} · Seit ${dateLabel(member.created_at)}`;
  info.append(name, meta); card.append(info);
  if (member.role === "member") {
    const actions = document.createElement("div"); actions.className = "member-actions";
    if (member.status === "pending" || member.status === "blocked") {
      const approve = document.createElement("button"); approve.type = "button"; approve.className = "small-button";
      approve.textContent = member.status === "pending" ? "Freischalten" : "Wieder freigeben";
      approve.addEventListener("click", () => changeMemberStatus(member.id, "approved", approve)); actions.append(approve);
    }
    if (member.status === "pending" || member.status === "approved") {
      const block = document.createElement("button"); block.type = "button"; block.className = "small-button danger";
      block.textContent = member.status === "pending" ? "Ablehnen" : "Sperren";
      block.addEventListener("click", () => changeMemberStatus(member.id, "blocked", block)); actions.append(block);
    }
    if (actions.childElementCount) card.append(actions);
  } else {
    const note = document.createElement("span"); note.className = "admin-tag"; note.textContent = "Geschützt"; card.append(note);
  }
  return card;
}
async function loadMembers() {
  if (!supabase || currentProfile?.role !== "admin" || currentProfile?.status !== "approved") return;
  adminMessage.textContent = "Mitglieder werden geladen …"; membersList.replaceChildren();
  const { data, error } = await supabase.rpc("admin_get_members");
  if (error) { adminMessage.textContent = `Mitglieder konnten nicht geladen werden: ${error.message}`; return; }
  const members = Array.isArray(data?.members) ? data.members : [];
  const maxMembers = Number(data?.max_members ?? 15), approved = Number(data?.approved_count ?? 0);
  $("#approved-count").textContent = String(approved);
  $("#free-count").textContent = String(Math.max(0, maxMembers - approved));
  $("#pending-count").textContent = String(members.filter((m) => m.status === "pending").length);
  if (!members.length) {
    const empty = document.createElement("p"); empty.className = "muted";
    empty.textContent = "Noch keine Mitglieder vorhanden."; membersList.append(empty);
  } else for (const member of members) membersList.append(createMemberCard(member));
  adminMessage.textContent = `Mitgliederlimit: ${maxMembers} Personen.`;
}
async function changeMemberStatus(userId, newStatus, button) {
  if (!supabase) return;
  const actionText = newStatus === "approved" ? "freischalten" : "sperren";
  if (!window.confirm(`Möchtest du dieses Mitglied wirklich ${actionText}?`)) return;
  button.disabled = true; adminMessage.textContent = "Änderung wird gespeichert …";
  const { error } = await supabase.rpc("admin_set_member_status", { target_user_id: userId, new_status: newStatus });
  if (error) { adminMessage.textContent = `Änderung fehlgeschlagen: ${error.message}`; button.disabled = false; return; }
  adminMessage.textContent = "Mitgliedsstatus wurde aktualisiert."; await loadMembers();
}

/* Videochat: LiveKit token is issued by the authenticated Supabase Edge Function. */
function setVideoStatus(message) { if (videoStatus) videoStatus.textContent = message; }
function makeVideoTile(participant, local = false) {
  let tile = videoTiles.get(participant.identity);
  if (tile) return tile;
  const article = document.createElement("article"); article.className = "video-tile";
  const media = document.createElement("div"); media.className = "video-media";
  const placeholder = document.createElement("div"); placeholder.className = "video-placeholder"; placeholder.textContent = "📷 Kamera aus";
  const name = document.createElement("span"); name.className = "video-name";
  name.textContent = `${participant.name || (local ? currentProfile?.display_name : "") || "Mitglied"}${local ? " (Du)" : ""}`;
  media.append(placeholder); article.append(media, name); videoGrid.append(article);
  tile = { article, media, placeholder }; videoTiles.set(participant.identity, tile); return tile;
}
function attachVideo(track, participant, local = false) {
  const tile = makeVideoTile(participant, local);
  const element = track.attach(); element.autoplay = true; element.playsInline = true; element.className = "video-stream";
  tile.media.querySelectorAll("video").forEach((old) => old.remove());
  tile.media.prepend(element); tile.placeholder.classList.add("hidden");
}
function attachAudio(track) {
  const element = track.attach(); element.autoplay = true; element.style.display = "none";
  element.dataset.livekitAudio = "true"; document.body.append(element);
}
function removeVideoTile(identity) {
  const tile = videoTiles.get(identity); if (!tile) return;
  tile.media.querySelectorAll("video").forEach((el) => el.remove());
  tile.article.remove(); videoTiles.delete(identity);
}
async function joinVideoRoom() {
  if (!supabase || !currentProfile || currentProfile.status !== "approved") {
    setVideoStatus("Nur freigeschaltete Mitglieder können teilnehmen."); return;
  }
  videoJoinButton.disabled = true; setVideoStatus("Videochat wird verbunden …");
  try {
    const { data, error } = await supabase.functions.invoke("livekit-token", { body: {} });
    if (error || !data?.token || !data?.serverUrl) throw new Error(data?.error || error?.message || "Zugangstoken konnte nicht geladen werden.");
    const room = new Room({ adaptiveStream: true, dynacast: true });
    livekitRoom = room;
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      makeVideoTile(participant);
      if (track.kind === Track.Kind.Video) attachVideo(track, participant);
      if (track.kind === Track.Kind.Audio) attachAudio(track);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      track.detach().forEach((el) => el.remove());
      if (track.kind === Track.Kind.Video) videoTiles.get(participant.identity)?.placeholder.classList.remove("hidden");
    });
    room.on(RoomEvent.ParticipantConnected, (participant) => makeVideoTile(participant));
    room.on(RoomEvent.ParticipantDisconnected, (participant) => removeVideoTile(participant.identity));
    room.on(RoomEvent.Disconnected, () => {
      videoGrid.replaceChildren(); videoTiles.clear(); livekitRoom = null;
      videoJoinButton.disabled = false; videoJoinButton.classList.remove("hidden");
      videoLeaveButton.classList.add("hidden"); videoMicButton.classList.add("hidden"); videoCameraButton.classList.add("hidden");
      $("#video-switch-camera-wrap").classList.add("hidden");
      setVideoStatus("Videochat-Verbindung beendet.");
    });
    await room.connect(data.serverUrl, data.token);
    makeVideoTile(room.localParticipant, true);
    for (const participant of room.remoteParticipants.values()) {
      makeVideoTile(participant);
      for (const publication of participant.trackPublications.values()) {
        if (publication.track?.kind === Track.Kind.Video) attachVideo(publication.track, participant);
        if (publication.track?.kind === Track.Kind.Audio) attachAudio(publication.track);
      }
    }
    cameraFacingMode = "user";
    await room.localParticipant.setCameraEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);
    const localVideoPublication = [...room.localParticipant.trackPublications.values()]
      .find((publication) => publication.kind === Track.Kind.Video);
    if (localVideoPublication?.track) attachVideo(localVideoPublication.track, room.localParticipant, true);
    micEnabled = true; cameraEnabled = true;
    videoJoinButton.classList.add("hidden"); videoJoinButton.disabled = false;
    videoLeaveButton.classList.remove("hidden"); videoMicButton.classList.remove("hidden"); videoCameraButton.classList.remove("hidden");
    $("#video-switch-camera-wrap").classList.remove("hidden");
    $("#video-switch-camera-button").value = "user";
    videoMicButton.textContent = "🎙️ Mikrofon ausschalten";
    videoCameraButton.textContent = "📷 Kamera ausschalten";
    setVideoStatus("Du bist im SARYA-Videochat.");
  } catch (error) {
    console.error("SARYA Videochat:", error);
    if (livekitRoom) { try { await livekitRoom.disconnect(); } catch (_) {} livekitRoom = null; }
    videoJoinButton.disabled = false; setVideoStatus(`Videochat konnte nicht gestartet werden: ${error.message}`);
  }
}
async function leaveVideoRoom() {
  if (livekitRoom) await livekitRoom.disconnect();
  else {
    videoJoinButton.disabled = false; videoJoinButton.classList.remove("hidden");
    videoLeaveButton.classList.add("hidden"); videoMicButton.classList.add("hidden"); videoCameraButton.classList.add("hidden");
    $("#video-switch-camera-wrap").classList.add("hidden");
  }
  videoGrid.replaceChildren(); videoTiles.clear();
}
async function toggleVideoMic() {
  if (!livekitRoom) return;
  try {
    micEnabled = !micEnabled; await livekitRoom.localParticipant.setMicrophoneEnabled(micEnabled);
    videoMicButton.textContent = micEnabled ? "🎙️ Mikrofon ausschalten" : "🔇 Mikrofon einschalten";
  } catch (error) { micEnabled = !micEnabled; setVideoStatus(`Mikrofon konnte nicht geändert werden: ${error.message}`); }
}
async function toggleVideoCamera() {
  if (!livekitRoom) return;
  const nextState = !cameraEnabled;
  videoCameraButton.disabled = true;
  try {
    await livekitRoom.localParticipant.setCameraEnabled(nextState);
    cameraEnabled = nextState;
    const tile = makeVideoTile(livekitRoom.localParticipant, true);
    if (cameraEnabled) {
      const publication = [...livekitRoom.localParticipant.trackPublications.values()]
        .find((item) => item.kind === Track.Kind.Video);
      if (publication?.track) {
        attachVideo(publication.track, livekitRoom.localParticipant, true);
        setVideoStatus("Kamera ist eingeschaltet.");
      } else {
        tile.placeholder.classList.remove("hidden");
        setVideoStatus("Kamera wurde aktiviert, aber das Videobild ist noch nicht verfügbar.");
      }
      videoCameraButton.textContent = "📷 Kamera ausschalten";
    } else {
      tile.media.querySelectorAll("video").forEach((video) => {
        video.srcObject = null; video.remove();
      });
      tile.placeholder.classList.remove("hidden");
      videoCameraButton.textContent = "🚫 Kamera einschalten";
      setVideoStatus("Kamera ist ausgeschaltet.");
    }
  } catch (error) {
    setVideoStatus(`Kamera konnte nicht geändert werden: ${error.message}`);
  } finally { videoCameraButton.disabled = false; }
}
async function switchVideoCamera() {
  if (!livekitRoom || !cameraEnabled) {
    setVideoStatus("Schalte zuerst die Kamera ein.");
    $("#video-switch-camera-button").value = cameraFacingMode; return;
  }
  const publication = [...livekitRoom.localParticipant.trackPublications.values()]
    .find((item) => item.kind === Track.Kind.Video);
  if (!publication?.track) {
    setVideoStatus("Der lokale Kamerastream ist nicht verfügbar.");
    $("#video-switch-camera-button").value = cameraFacingMode; return;
  }
  const select = $("#video-switch-camera-button"), nextFacingMode = select.value;
  select.disabled = true;
  try {
    await publication.track.restartTrack({ facingMode: nextFacingMode });
    cameraFacingMode = nextFacingMode;
    setVideoStatus(cameraFacingMode === "user" ? "Frontkamera (Selfie) ist aktiv." : "Rückkamera ist aktiv.");
    attachVideo(publication.track, livekitRoom.localParticipant, true);
  } catch (error) {
    select.value = cameraFacingMode;
    setVideoStatus(`Kamera konnte nicht gewechselt werden: ${error.message}`);
  } finally { select.disabled = false; }
}

/* SARYA game: "Wer bin ich?" */
const gameView = $("#game-view");
const gameStatus = $("#game-status");
let currentGameRoomId = null, currentGameState = null, currentGameIsHost = false;
let gameRefreshTimer = null;
const gameWordBank = {
  "Prominente": ["Taylor Swift", "Dwayne Johnson", "Beyoncé", "Ed Sheeran", "Rihanna", "Keanu Reeves", "Adele", "Leonardo DiCaprio", "Helene Fischer", "Tom Holland", "Shakira", "Chris Hemsworth", "Lady Gaga", "Eminem", "Zendaya", "Harry Styles"],
  "Filme": ["Titanic", "Avatar", "Der König der Löwen", "Harry Potter", "Jurassic Park", "Findet Nemo", "Fluch der Karibik", "Kevin allein zu Haus", "Barbie", "Inception", "Frozen", "Shrek"],
  "Serien": ["Friends", "Game of Thrones", "Breaking Bad", "Haus des Geldes", "Stranger Things", "The Simpsons", "The Office", "Wednesday", "The Big Bang Theory", "Squid Game"],
  "Tiere": ["Elefant", "Pinguin", "Giraffe", "Känguru", "Delfin", "Faultier", "Krokodil", "Eule", "Koala", "Flamingo", "Waschbär", "Löwe", "Fledermaus", "Schildkröte"],
  "Gegenstände": ["Staubsauger", "Zahnbürste", "Regenschirm", "Mikrowelle", "Sonnenbrille", "Fernbedienung", "Kopfhörer", "Kühlschrank", "Schlüssel", "Toaster", "Schlafsack", "Koffer", "Taschenlampe", "Föhn"]
};
function setGameStatus(message) { if (gameStatus) gameStatus.textContent = message; }
function renderLudoTrack() {
  const grid = $("#ludo-track-grid");
  if (!grid || grid.dataset.ready === "1") return;
  const lanes = new Map();
  for (let r = 1; r <= 5; r++) lanes.set(`${r}-7`, "green");
  for (let c = 9; c <= 13; c++) lanes.set(`7-${c}`, "red");
  for (let r = 9; r <= 13; r++) lanes.set(`${r}-7`, "yellow");
  for (let c = 1; c <= 5; c++) lanes.set(`7-${c}`, "purple");
  const safe = new Set([0,8,13,21,26,34,39,47].map(index => LUDO_TRACK[index].join("-")));
  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      const inTrack = (r >= 6 && r <= 8) || (c >= 6 && c <= 8);
      if (!inTrack) continue;
      const cell = document.createElement("span");
      cell.className = "ludo-cell";
      const lane = lanes.get(`${r}-${c}`);
      if (lane) cell.classList.add(`lane-${lane}`);
      if (safe.has(`${r}-${c}`)) cell.classList.add("safe");
      cell.style.gridRow = String(r + 1);
      cell.style.gridColumn = String(c + 1);
      grid.appendChild(cell);
    }
  }
  grid.dataset.ready = "1";
}
let currentLudoRoomId = null, currentLudoState = null, ludoRefreshTimer = null, ludoChannel = null;
const LUDO_COLORS = ["green", "red", "purple", "yellow"];
const LUDO_DICE = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const LUDO_TRACK = [
  [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],[1,8],[2,8],[3,8],[4,8],[5,8],
  [6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],[8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],[13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],[6,0]
];
const LUDO_HOME_LANES = {
  green: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  red: [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  yellow: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
  purple: [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
};
function setLudoStatus(message) { const el = $("#ludo-status"); if (el) el.textContent = message; }
function showLudo() {
  hideMemberSections();
  renderLudoTrack();
  $("#ludo-view").classList.remove("hidden");
  setActiveNav("games");
  if (!currentLudoRoomId) currentLudoRoomId = localStorage.getItem("sarya_ludo_room_id");
  if (currentLudoRoomId) { watchLudoRoom(); refreshLudoState(); }
}
function stopLudoRefresh() {
  if (ludoRefreshTimer) clearInterval(ludoRefreshTimer);
  ludoRefreshTimer = null;
  if (ludoChannel) { supabase?.removeChannel(ludoChannel); ludoChannel = null; }
}
function watchLudoRoom() {
  stopLudoRefresh();
  if (supabase && currentLudoRoomId) {
    ludoChannel = supabase.channel(`sarya-ludo-${currentLudoRoomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sarya_ludo_rooms", filter: `id=eq.${currentLudoRoomId}` }, () => refreshLudoState(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "sarya_ludo_players", filter: `room_id=eq.${currentLudoRoomId}` }, () => refreshLudoState(true))
      .subscribe();
  }
  ludoRefreshTimer = setInterval(() => { if (currentLudoRoomId && !$("#ludo-view").classList.contains("hidden")) refreshLudoState(true); }, 3500);
}
function renderLudoPlayers(players) {
  const count = players.length;
  $("#ludo-player-count").textContent = `${count}/4`;
  $("#ludo-round-count").textContent = `${count} / 4 Spieler`;
  const list = $("#ludo-player-list"); list.replaceChildren();
  for (const color of LUDO_COLORS) {
    const player = players.find(p => p.color === color);
    const row = document.createElement("div"); row.className = "ludo-player-slot";
    const dot = document.createElement("span"); dot.className = `ludo-slot-color ${color}`;
    const avatar = document.createElement("span"); avatar.className = "ludo-avatar";
    setAvatarElement(avatar, player?.avatar_path || null, (player?.display_name || "+").slice(0,1).toUpperCase());
    const name = document.createElement("span"); name.className = "ludo-player-name"; name.textContent = player ? `${player.display_name}${player.user_id === currentUserId ? " (Du)" : ""}` : `${({green:"Grün",red:"Rot",purple:"Lila",yellow:"Gelb"})[color]} · Freier Platz`;
    row.append(dot, avatar, name); list.append(row);
    const home = document.querySelector(`.ludo-home[data-color="${color}"]`);
    if (home) {
      const homeAvatar = home.querySelector(".ludo-home-avatar");
      setAvatarElement(homeAvatar, player?.avatar_path || null, player ? (player.display_name.slice(0,1).toUpperCase()) : "+");
      home.querySelector(".ludo-home-profile strong").textContent = player?.display_name || "Platz frei";
      const pawns = [...home.querySelectorAll(".ludo-home-pawns i")];
      pawns.forEach((pawn,i) => { pawn.style.opacity = !player || (player.pieces || [-1,-1,-1,-1])[i] === -1 ? "1" : ".18"; });
    }
  }
}
function renderLudoPieces(players) {
  const grid = $("#ludo-track-grid");
  grid.querySelectorAll(".ludo-piece-token").forEach(el => el.remove());
  const offsets = {green:0,red:13,yellow:26,purple:39};
  for (const player of players) {
    (player.pieces || []).forEach((progress,index) => {
      if (progress < 0 || progress >= 57) return;
      const coord = progress <= 51 ? LUDO_TRACK[(offsets[player.color] + progress) % 52] : LUDO_HOME_LANES[player.color][progress - 52];
      if (!coord) return;
      const token = document.createElement("span"); token.className = `ludo-piece-token ${player.color}`;
      token.textContent = String(index + 1); token.title = `${player.display_name} – Figur ${index + 1}`;
      token.style.gridRow = String(coord[0] + 1); token.style.gridColumn = String(coord[1] + 1);
      grid.append(token);
    });
  }
}
function renderLudoState(state) {
  currentLudoState = state;
  const players = state.players || [];
  renderLudoPlayers(players); renderLudoPieces(players);
  $("#ludo-room-tools").classList.remove("hidden");
  $("#ludo-create-room").disabled = state.status !== "finished";
  $("#ludo-create-room").textContent = state.status === "finished" ? "＋ Neue Runde erstellen" : "Spielraum erstellt";
  $("#ludo-room-label").classList.add("hidden");
  $("#ludo-room-input").classList.add("hidden");
  $("#ludo-join-room").classList.add("hidden");
  $("#ludo-room-id").textContent = state.id;
  $("#ludo-room-input").value = state.id;
  const isHost = state.host_id === currentUserId;
  const currentPlayer = players.find(p => p.user_id === state.turn_player_id);
  const myPlayer = players.find(p => p.user_id === currentUserId);
  const active = state.status === "active";
  $("#ludo-start-room").classList.toggle("hidden", !(isHost && state.status === "waiting"));
  $("#ludo-start-room").disabled = players.length < 2;
  $("#ludo-roll-button").disabled = !(active && state.turn_player_id === currentUserId && state.dice_value == null);
  $("#ludo-roll-button").textContent = active && state.turn_player_id === currentUserId ? "Würfeln" : "Würfeln";
  $("#ludo-dice-preview").textContent = state.dice_value ? LUDO_DICE[state.dice_value-1] : "⚄";
  const moves = $("#ludo-legal-moves"); moves.replaceChildren();
  if (state.dice_value && myPlayer && state.turn_player_id === currentUserId) {
    const legal = myPlayer.pieces.map((pos,i) => ({pos,i})).filter(x => (x.pos === -1 && state.dice_value === 6) || (x.pos >= 0 && x.pos + state.dice_value <= 57));
    if (legal.length) {
      const label = document.createElement("span"); label.className = "ludo-move-label"; label.textContent = "Welche Figur möchtest du ziehen?"; moves.append(label);
      legal.forEach(({i}) => { const b=document.createElement("button"); b.type="button"; b.className="ludo-move-button"; b.textContent=`Figur ${i+1} ziehen`; b.addEventListener("click",()=>moveLudoPiece(i+1)); moves.append(b); });
    }
  }
  if (state.status === "waiting") setLudoStatus(isHost ? (players.length < 2 ? "Warte auf mindestens einen weiteren Spieler. Teile die Spielraum-ID mit deiner Crew." : "Mindestens zwei Spieler sind bereit. Du kannst die Runde starten.") : "Du bist beigetreten. Warte auf den Host.");
  else if (state.status === "finished") setLudoStatus(`🏆 ${players.find(p=>p.user_id===state.winner_id)?.display_name || "Ein Spieler"} hat gewonnen!`);
  else setLudoStatus(currentPlayer ? (state.turn_player_id === currentUserId ? "Du bist am Zug. Würfle!" : `${currentPlayer.display_name} ist am Zug.`) : "Spiel läuft.");
}
async function refreshLudoState(silent=false) {
  if (!supabase || !currentLudoRoomId) return;
  const {data,error}=await supabase.rpc("sarya_ludo_get_state",{p_room_id:currentLudoRoomId});
  if (error) { if(!silent) setLudoStatus(`Spielstand konnte nicht geladen werden: ${error.message}`); return; }
  renderLudoState(data);
}
async function createLudoRoom() {
  const button=$("#ludo-create-room"); button.disabled=true; setLudoStatus("Spielraum wird erstellt …");
  try { const {data,error}=await supabase.rpc("sarya_ludo_create_room"); if(error) throw error; currentLudoRoomId=data; localStorage.setItem("sarya_ludo_room_id", data); $("#ludo-room-label").classList.remove("hidden"); $("#ludo-room-input").classList.remove("hidden"); $("#ludo-join-room").classList.remove("hidden"); watchLudoRoom(); await refreshLudoState(); }
  catch(error) { setLudoStatus(`Spielraum konnte nicht erstellt werden: ${error.message}`); }
  finally { button.disabled = !!(currentLudoState && currentLudoState.status !== "finished"); }
}
async function joinLudoRoom() {
  const id=$("#ludo-room-input").value.trim();
  if(!id) { setLudoStatus("Bitte füge eine Spielraum-ID ein."); return; }
  const button=$("#ludo-join-room"); button.disabled=true; setLudoStatus("Spielraum wird gesucht …");
  try { const {data,error}=await supabase.rpc("sarya_ludo_join_room",{p_room_id:id}); if(error) throw error; currentLudoRoomId=id; localStorage.setItem("sarya_ludo_room_id", id); watchLudoRoom(); await refreshLudoState(); }
  catch(error) { setLudoStatus(`Beitritt fehlgeschlagen: ${error.message}`); }
  finally { button.disabled=false; }
}
async function startLudoRoom() {
  if(!currentLudoRoomId) return;
  const button=$("#ludo-start-room"); button.disabled=true;
  try { const {error}=await supabase.rpc("sarya_ludo_start_room",{p_room_id:currentLudoRoomId}); if(error) throw error; await refreshLudoState(); }
  catch(error) { setLudoStatus(`Spielstart fehlgeschlagen: ${error.message}`); }
  finally { button.disabled=false; }
}
async function leaveLudoRoom() {
  if(!currentLudoRoomId) return;
  if(!confirm("Möchtest du den Ludo-Spielraum verlassen? Ein laufendes Spiel kann nicht verlassen werden.")) return;
  try {
    const {error}=await supabase.rpc("sarya_ludo_leave_room",{p_room_id:currentLudoRoomId});
    if(error) throw error;
    stopLudoRefresh(); currentLudoRoomId=null; currentLudoState=null; localStorage.removeItem("sarya_ludo_room_id");
    $("#ludo-room-tools").classList.add("hidden");
    $("#ludo-create-room").disabled=false; $("#ludo-create-room").textContent="＋ Spielraum erstellen";
    $("#ludo-room-label").classList.remove("hidden"); $("#ludo-room-input").classList.remove("hidden"); $("#ludo-join-room").classList.remove("hidden");
    $("#ludo-player-list").replaceChildren(); renderLudoPlayers([]); renderLudoPieces([]);
    setLudoStatus("Du hast den Spielraum verlassen.");
  } catch(error) { setLudoStatus(`Spielraum konnte nicht verlassen werden: ${error.message}`); }
}
async function rollLudoDice() {
  if(!currentLudoRoomId) return;
  const button=$("#ludo-roll-button"); button.disabled=true;
  try { const {data,error}=await supabase.rpc("sarya_ludo_roll",{p_room_id:currentLudoRoomId}); if(error) throw error; await refreshLudoState(); if(data?.message) setLudoStatus(data.message); }
  catch(error) { setLudoStatus(`Würfeln fehlgeschlagen: ${error.message}`); }
  finally { if(!currentLudoState) button.disabled=false; }
}
async function moveLudoPiece(index) {
  if(!currentLudoRoomId) return;
  try { const {data,error}=await supabase.rpc("sarya_ludo_move",{p_room_id:currentLudoRoomId,p_piece_index:index}); if(error) throw error; await refreshLudoState(); if(data?.captured) setLudoStatus(`🎯 ${data.captured} gegnerische Figur(en) geschlagen!`); }
  catch(error) { setLudoStatus(`Zug fehlgeschlagen: ${error.message}`); }
}
function showGame() {
  stopLudoRefresh();
  hideMemberSections();
  gameView.classList.remove("hidden");
  setActiveNav("games");
  if (currentGameRoomId) refreshGameState();
}
function stopGameRefresh() {
  if (gameRefreshTimer) clearInterval(gameRefreshTimer);
  gameRefreshTimer = null;
}
function startGameRefresh() {
  stopGameRefresh();
  gameRefreshTimer = setInterval(() => {
    if (!gameView.classList.contains("hidden") && currentGameRoomId) refreshGameState(true);
  }, 5000);
}
function gameErrorMessage(error) {
  const message = error?.message || String(error || "Unbekannter Fehler");
  if (/Freigeschaltete Anmeldung|approved|Anmeldung erforderlich/i.test(message))
    return "Bitte melde dich mit einem freigeschalteten Mitgliedskonto an.";
  return message;
}
function extractRoomId(data) {
  if (typeof data === "string") return data;
  if (data?.room_id) return data.room_id;
  if (data?.id) return data.id;
  if (data?.data && typeof data.data === "string") return data.data;
  return null;
}
function renderGamePlayers(players, currentTurn) {
  const hostControls = $("#game-host-controls");
  hostControls.classList.toggle("hidden", !currentGameIsHost || currentGameState?.status !== "waiting");
  const container = $("#game-players"); container.replaceChildren();
  if (!players?.length) { container.textContent = "Noch keine Spieler im Raum."; return; }
  for (const player of players) {
    const row = document.createElement("div"); row.className = "game-player";
    if (player.turn_order === currentTurn && currentGameState?.status === "active") row.classList.add("is-current");
    const name = document.createElement("strong");
    name.textContent = `${player.display_name || "Mitglied"}${player.user_id === currentUserId ? " (Du)" : ""}`;
    const state = document.createElement("span"); state.className = "game-player-state";
    state.textContent = player.solved ? "Fertig" : (player.turn_order === currentTurn && currentGameState?.status === "active" ? "Am Zug" : `Platz ${player.turn_order}`);
    const score = document.createElement("span"); score.className = "game-player-score"; score.textContent = `${Number(player.score || 0)} P.`;
    row.append(name, state, score); container.append(row);
  }
}
async function refreshGameState(silent = false) {
  if (!supabase || !currentGameRoomId) return;
  const { data, error } = await supabase.rpc("sarya_game_get_state", { p_room_id: currentGameRoomId });
  if (error) { if (!silent) setGameStatus(`Spielstand konnte nicht geladen werden: ${gameErrorMessage(error)}`); return; }
  currentGameState = data;

  // Wichtig: Der RPC-Parameter heißt in Supabase target_room_id, nicht p_room_id.
  const { data: hostCheck, error: hostCheckError } = await supabase.rpc("sarya_game_is_host", {
    target_room_id: currentGameRoomId
  });
  currentGameIsHost = !hostCheckError && hostCheck === true;
  if (hostCheckError) console.error("SARYA Spielleiter-Prüfung:", hostCheckError);

  $("#game-lobby").classList.add("hidden"); $("#game-room-panel").classList.remove("hidden");
  $("#game-room-code-display").textContent = currentGameRoomId;
  renderGamePlayers(data.players || [], data.current_turn);
  const myPlayer = (data.players || []).find(p => p.user_id === currentUserId);
  const activePlayer = (data.players || []).find(p => p.turn_order === data.current_turn);
  const isActive = data.status === "active";
  $("#game-active-panel").classList.toggle("hidden", !isActive);
  $("#game-finished-panel").classList.toggle("hidden", data.status !== "finished");
  if (data.status === "waiting") setGameStatus("Warte auf weitere Spieler und den Spielstart durch den Spielleiter.");
  else if (data.status === "finished") setGameStatus("Diese Spielrunde ist beendet.");
  else setGameStatus("Das Spiel läuft. Die Übersicht aktualisiert sich automatisch.");
  if (!isActive) return;
  $("#game-current-player").textContent = activePlayer?.display_name || "Unbekannt";
  const isMyTurn = activePlayer?.user_id === currentUserId;
  $("#game-answer-panel").classList.toggle("hidden", !isMyTurn);
  $("#game-your-word-panel").classList.add("hidden");
  $("#game-visible-words").replaceChildren();
  const { data: visibleData, error: visibleError } = await supabase.rpc("sarya_game_get_visible_words", { p_room_id: currentGameRoomId });
  if (!visibleError) {
    for (const item of (visibleData?.players || [])) {
      const line = document.createElement("div"); line.className = "game-visible-word";
      const who = document.createElement("strong"); who.textContent = `${item.display_name || "Mitglied"}: `;
      line.append(who, document.createTextNode(item.word || "Begriff nicht verfügbar"));
      $("#game-visible-words").append(line);
    }
  }
  const { data: hintsData, error: hintsError } = await supabase.rpc("sarya_game_get_hints", { p_room_id: currentGameRoomId });
  const hintsBox = $("#game-hints"); hintsBox.replaceChildren();
  if (hintsError || !(hintsData?.hints || []).length) {
    const empty = document.createElement("p"); empty.className = "muted"; empty.textContent = "Noch keine Hinweise."; hintsBox.append(empty);
  } else {
    for (const hint of hintsData.hints) {
      const item = document.createElement("div"); item.className = "game-hint";
      const sender = document.createElement("strong"); sender.textContent = `${hint.sender_name || "Mitglied"}: `;
      item.append(sender, document.createTextNode(hint.hint)); hintsBox.append(item);
    }
  }
  $("#game-hint-form").classList.toggle("hidden", isMyTurn);
  if (!myPlayer) setGameStatus("Du bist nicht als Spieler in diesem Raum eingetragen.");
}
async function createGameRoom() {
  const button = $("#game-create-room"); button.disabled = true;
  const { data, error } = await supabase.rpc("sarya_game_create_room");
  button.disabled = false;
  if (error) { setGameStatus(`Spielraum konnte nicht erstellt werden: ${gameErrorMessage(error)}`); return; }
  const roomId = extractRoomId(data);
  if (!roomId) { setGameStatus("Spielraum wurde erstellt, aber die Raum-ID konnte nicht aus der Serverantwort gelesen werden."); return; }
  currentGameRoomId = roomId; $("#game-room-code").value = roomId;
  await refreshGameState(); startGameRefresh();
}
async function joinGameRoom() {
  const roomId = $("#game-room-code").value.trim();
  if (!roomId) { setGameStatus("Bitte gib zuerst eine Spielraum-ID ein."); return; }
  const button = $("#game-join-room"); button.disabled = true;
  const { data, error } = await supabase.rpc("sarya_game_join_room", { target_room_id: roomId });
  button.disabled = false;
  if (error) { setGameStatus(`Beitritt fehlgeschlagen: ${gameErrorMessage(error)}`); return; }
  currentGameRoomId = roomId;
  await refreshGameState(); startGameRefresh();
  setGameStatus(data?.message || "Du bist dem Spielraum beigetreten.");
}
async function assignWordsAndStart() {
  if (!currentGameRoomId || !currentGameState?.players?.length) return;
  const players = currentGameState.players, category = $("#game-category").value;
  const source = [...gameWordBank[category]];
  if (players.length > source.length) {
    setGameStatus(`Für diese Kategorie gibt es aktuell nur ${source.length} Begriffe. Wähle eine andere Kategorie.`); return;
  }
  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); [source[i], source[j]] = [source[j], source[i]];
  }
  const assignments = players.map((player, index) => ({ player_id: player.player_id, word: source[index], category }));
  const button = $("#game-assign-start"); button.disabled = true;
  const { error: assignError } = await supabase.rpc("sarya_game_assign_words", { p_room_id: currentGameRoomId, p_assignments: assignments });
  if (assignError) { button.disabled = false; setGameStatus(`Begriffe konnten nicht verteilt werden: ${gameErrorMessage(assignError)}`); return; }
  const { error: startError } = await supabase.rpc("sarya_game_start_room", { p_room_id: currentGameRoomId });
  button.disabled = false;
  if (startError) { setGameStatus(`Begriffe wurden verteilt, aber der Start ist fehlgeschlagen: ${gameErrorMessage(startError)}`); return; }
  await refreshGameState();
}
async function sendGameHint(event) {
  event.preventDefault();
  const input = $("#game-hint-input"), hint = input.value.trim();
  if (!hint || !currentGameRoomId) return;
  const { error } = await supabase.rpc("sarya_game_send_hint", { p_room_id: currentGameRoomId, p_hint: hint });
  if (error) { setGameStatus(`Hinweis konnte nicht gesendet werden: ${gameErrorMessage(error)}`); return; }
  input.value = ""; setGameStatus("Hinweis wurde an den aktiven Spieler gesendet."); await refreshGameState(true);
}
async function submitGameAnswer(event) {
  event.preventDefault();
  const answer = $("#game-answer").value.trim();
  if (!answer || !currentGameRoomId) return;
  const { data, error } = await supabase.rpc("sarya_game_submit_answer", { p_room_id: currentGameRoomId, p_answer: answer });
  if (error) { setGameStatus(`Antwort konnte nicht geprüft werden: ${gameErrorMessage(error)}`); return; }
  $("#game-answer").value = "";
  setGameStatus(data?.message || (data?.correct ? "Richtig geraten!" : "Das war leider nicht richtig."));
  await refreshGameState(true);
}
async function skipGameTurn() {
  if (!currentGameRoomId || !window.confirm("Möchtest du den aktuellen Spieler wirklich überspringen?")) return;
  const { data, error } = await supabase.rpc("sarya_game_skip_turn", { p_room_id: currentGameRoomId });
  if (error) { setGameStatus(`Spieler konnte nicht übersprungen werden: ${gameErrorMessage(error)}`); return; }
  setGameStatus(data?.message || "Der Spieler wurde übersprungen."); await refreshGameState(true);
}
async function endGameRoom() {
  if (!currentGameRoomId || !window.confirm("Möchtest du das Spiel wirklich beenden?")) return;
  const { data, error } = await supabase.rpc("sarya_game_end_room", { p_room_id: currentGameRoomId });
  if (error) { setGameStatus(`Spiel konnte nicht beendet werden: ${gameErrorMessage(error)}`); return; }
  setGameStatus(data?.message || "Spiel beendet."); await refreshGameState(true);
}
function leaveGameRoom() {
  stopGameRefresh(); currentGameRoomId = null; currentGameState = null; currentGameIsHost = false;
  $("#game-room-panel").classList.add("hidden"); $("#game-lobby").classList.remove("hidden");
  $("#game-room-code").value = ""; setGameStatus("Du hast die lokale Spielansicht verlassen. Der Spielraum bleibt bestehen."); showLounge();
}

async function renderSession(session) {
  if (loadingSession) return;
  loadingSession = true;
  try {
    await leaveVideoRoom(); await stopLoungePresence();
    if (!session) { showLogin(); return; }
    showMember(); showLounge();
    memberMessage.textContent = "Profil wird geladen …"; adminMessage.textContent = "";
    adminView.classList.add("hidden"); loungeCard.classList.add("hidden");
    chatView.classList.add("hidden"); videoView.classList.add("hidden");
    const { data: profile, error } = await supabase.from("profiles")
      .select("display_name, role, status, avatar_path").eq("id", session.user.id).single();
    if (error || !profile) {
      currentProfile = null; memberStatus.textContent = "Dein Profil konnte nicht geladen werden.";
      memberMessage.textContent = error?.message ?? "Kein Profil gefunden."; return;
    }
    currentProfile = profile; currentUserId = session.user.id;
    profileNameCache.set(currentUserId, profile.display_name || "Mitglied");
    profileAvatarCache.set(currentUserId, profile.avatar_path || null);
    setUnreadBadge("chat-nav-unread", 0);
    setUnreadBadge("group-tab-unread", 0);
    setUnreadBadge("private-tab-unread", 0);
    welcomeTitle.textContent = `Hallo, ${profile.display_name}`;
    if (profile.status === "approved") {
      $("#bottom-nav").classList.remove("hidden");
      setActiveNav("home");
      memberStatus.textContent = profile.role === "admin" ? "Administrator · Zugang freigeschaltet" : "Mitglied · Zugang freigeschaltet";
      loungeCard.classList.remove("hidden"); memberMessage.textContent = "";
      $("#open-admin-button").classList.toggle("hidden", profile.role !== "admin");
      await startLoungePresence(session, profile);
      await refreshUnreadCounters();
    } else if (profile.status === "pending") {
      memberStatus.textContent = "Deine Registrierung wartet auf die Freigabe durch den Administrator.";
      memberMessage.textContent = "Du kannst die Lounge erst nach der Freischaltung betreten.";
    } else {
      memberStatus.textContent = "Dein Zugang ist derzeit gesperrt."; memberMessage.textContent = "Bitte wende dich an den Administrator.";
    }
  } finally { loadingSession = false; }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) { loginMessage.textContent = "Bitte zuerst den Publishable Key in config.js eintragen."; return; }
  loginButton.disabled = true; loginButton.textContent = "Anmeldung läuft …"; loginMessage.textContent = "";
  const email = $("#email").value.trim(), password = $("#password").value;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  loginButton.disabled = false; loginButton.textContent = "Zur Party";
  if (error) { loginMessage.textContent = "Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort prüfen."; return; }
  await renderSession(data.session);
});
const showSignupButton = $("#show-signup-button");
const backToLoginButton = $("#back-to-login-button");
showSignupButton.addEventListener("click", () => {
  $("#login-form").classList.add("hidden");
  $("#signup-panel").classList.remove("hidden");
  loginMessage.textContent = "";
});
backToLoginButton.addEventListener("click", () => {
  $("#signup-panel").classList.add("hidden");
  $("#login-form").classList.remove("hidden");
  $("#signup-message").textContent = "";
});
signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) { $("#signup-message").textContent = "Die Datenbankverbindung ist nicht eingerichtet."; return; }
  const displayName = $("#signup-display-name").value.trim();
  const email = $("#signup-email").value.trim();
  const password = $("#signup-password").value;
  const inviteCode = $("#signup-invite-code").value.trim().toUpperCase();
  const status = $("#signup-message");
  if (displayName.length < 2 || displayName.length > 40) { status.textContent = "Der Anzeigename muss zwischen 2 und 40 Zeichen lang sein."; return; }
  if (password.length < 8) { status.textContent = "Das Passwort muss mindestens 8 Zeichen lang sein."; return; }
  signupButton.disabled = true; signupButton.textContent = "Registrierung läuft …"; status.textContent = "";
  try {
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { data: { display_name: displayName, invite_code: inviteCode } }
    });
    if (error) throw error;
    if (data.session) {
      status.textContent = "Konto erstellt. Bitte bestätige deine E-Mail-Adresse und melde dich anschließend an.";
    } else {
      status.textContent = "Registrierung gestartet. Bitte bestätige den Link in deiner E-Mail. Danach kannst du dich anmelden; deine Freigabe steht noch aus.";
    }
    signupForm.reset();
  } catch (error) {
    const msg = String(error?.message || "");
    status.textContent = /invite|einladung|code/i.test(msg)
      ? "Der Einladungscode ist ungültig oder wurde bereits verwendet."
      : `Registrierung fehlgeschlagen: ${msg || "Bitte Eingaben prüfen."}`;
  } finally {
    signupButton.disabled = false; signupButton.textContent = "Konto erstellen";
  }
});

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    const destination = item.dataset.nav;
    if (destination === "home") showLounge();
    else if (destination === "games") showLudo();
    else if (destination === "chat") showChat();
    else if (destination === "profile") showProfile();
  });
});

async function deleteOwnAccount() {
  const button = $("#delete-account-button");
  const status = $("#delete-account-status");
  if (!supabase || !currentUserId || !currentProfile) {
    status.textContent = "Du bist nicht angemeldet. Bitte melde dich erneut an.";
    return;
  }

  const confirmed = window.confirm(
    "Möchtest du dein SARYA-Konto wirklich endgültig löschen?\n\n" +
    "Dein Profil wird anonymisiert. Gruppen- und Privatnachrichten bleiben erhalten. " +
    "Diese Aktion kann nicht rückgängig gemacht werden."
  );
  if (!confirmed) return;

  button.disabled = true;
  status.textContent = "Konto wird anonymisiert und gelöscht …";
  try {
    await leaveVideoRoom();
    await stopLoungePresence();

    const { data, error } = await supabase.functions.invoke("Delete-Account-", {
      body: { confirm: true }
    });
    if (error) {
      let detail = error.message || "Unbekannter Fehler";
      try {
        const response = error.context;
        if (response && typeof response.json === "function") {
          const payload = await response.json();
          detail = payload?.error || payload?.message || detail;
        }
      } catch (_) {}
      throw new Error(detail);
    }
    if (data?.error) throw new Error(data.error);
    if (data === null || data === undefined) {
      throw new Error("Der Server hat keine Bestätigung zurückgegeben. Bitte Status prüfen, bevor du es erneut versuchst.");
    }

    await supabase.auth.signOut();
    showLogin("Dein Konto wurde gelöscht. Dein Profil wurde anonymisiert; deine Nachrichten bleiben erhalten.");
  } catch (error) {
    console.error("SARYA account deletion failed:", error);
    status.textContent = `Kontolöschung fehlgeschlagen: ${error?.message || "Bitte erneut versuchen."}`;
    button.disabled = false;
  }
}

$("#logout-button").addEventListener("click", async () => {
  await leaveVideoRoom(); await stopLoungePresence();
  if (supabase) await supabase.auth.signOut();
  showLogin("Du wurdest abgemeldet.");
});
$("#create-invite-button").addEventListener("click", async () => {
  const button = $("#create-invite-button"), output = $("#invite-code-output");
  if (!supabase || currentProfile?.role !== "admin" || currentProfile?.status !== "approved") return;
  button.disabled = true; output.textContent = "Einladungscode wird erstellt …";
  const { data, error } = await supabase.rpc("sarya_admin_create_invite_code");
  button.disabled = false;
  if (error || !data) { output.textContent = `Code konnte nicht erstellt werden: ${error?.message || "Unbekannter Fehler"}`; return; }
  output.textContent = `Neuer einmaliger Einladungscode: ${data}`;
  try { await navigator.clipboard.writeText(data); output.textContent += " · In Zwischenablage kopiert"; } catch (_) {}
});
$("#refresh-members").addEventListener("click", loadMembers);
$("#open-admin-button").addEventListener("click", showAdminView);
$("#open-chat-button").addEventListener("click", showChat);
$("#back-to-lounge-button").addEventListener("click", showLounge);
chatMessageForm.addEventListener("submit", sendChatMessage);
$("#group-chat-tab").addEventListener("click", () => { setMessageMode("group"); loadChatMessages(); });
$("#private-chat-tab").addEventListener("click", () => setMessageMode("private"));
$("#member-search").addEventListener("input", renderMemberSearch);
$("#private-message-form").addEventListener("submit", sendPrivateMessage);
$("#private-back-button").addEventListener("click", closePrivateConversation);
$("#open-video-button").addEventListener("click", showVideo);
$("#back-from-video-button").addEventListener("click", showLounge);
videoJoinButton.addEventListener("click", joinVideoRoom);
videoLeaveButton.addEventListener("click", leaveVideoRoom);
videoMicButton.addEventListener("click", toggleVideoMic);
videoCameraButton.addEventListener("click", toggleVideoCamera);
$("#video-switch-camera-button").addEventListener("change", switchVideoCamera);

$("#open-game-button").addEventListener("click", showLudo);
$("#open-whoami-button").addEventListener("click", showGame);
$("#back-from-ludo-button").addEventListener("click", showLounge);
$("#ludo-open-whoami").addEventListener("click", showGame);
$("#ludo-create-room").addEventListener("click", createLudoRoom);
$("#ludo-join-room").addEventListener("click", joinLudoRoom);
$("#ludo-start-room").addEventListener("click", startLudoRoom);
$("#ludo-roll-button").addEventListener("click", rollLudoDice);
$("#ludo-leave-room").addEventListener("click", leaveLudoRoom);
$("#ludo-copy-room").addEventListener("click", async () => { if(!currentLudoRoomId)return; try { await navigator.clipboard.writeText(currentLudoRoomId); setLudoStatus("Spielraum-ID kopiert."); } catch (_) { setLudoStatus(`Spielraum-ID: ${currentLudoRoomId}`); } });
$("#back-from-game-button").addEventListener("click", showLounge);
$("#game-create-room").addEventListener("click", createGameRoom);
$("#game-join-room").addEventListener("click", joinGameRoom);
$("#game-refresh").addEventListener("click", () => refreshGameState());
$("#game-assign-start").addEventListener("click", assignWordsAndStart);
$("#game-hint-form").addEventListener("submit", sendGameHint);
$("#game-answer-form").addEventListener("submit", submitGameAnswer);
$("#game-skip").addEventListener("click", skipGameTurn);
$("#game-end").addEventListener("click", endGameRoom);
$("#game-leave-room").addEventListener("click", leaveGameRoom);
$("#game-copy-room").addEventListener("click", async () => {
  if (!currentGameRoomId) return;
  try { await navigator.clipboard.writeText(currentGameRoomId); setGameStatus("Raum-ID wurde kopiert."); }
  catch (_) { setGameStatus(`Raum-ID zum Kopieren: ${currentGameRoomId}`); }
});

if (supabase) {
  const { data: { session } } = await supabase.auth.getSession();
  await renderSession(session);
  supabase.auth.onAuthStateChange((_event, session) => queueMicrotask(() => renderSession(session)));
}
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

$("#save-profile-button").addEventListener("click", saveProfileChanges);
$("#delete-account-button").addEventListener("click", deleteOwnAccount);
