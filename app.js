import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Room, RoomEvent, Track } from "https://esm.sh/livekit-client@2";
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
const renderedMessageIds = new Set(), profileNameCache = new Map(), videoTiles = new Map();

if (configured) supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
else loginMessage.textContent = "Einrichtung fehlt noch: Bitte den Publishable Key in config.js eintragen.";

function showLogin(message = "") {
  loginView.classList.remove("hidden");
  memberView.classList.add("hidden");
  chatView.classList.add("hidden");
  videoView.classList.add("hidden");
  loginMessage.textContent = message;
  currentProfile = null;
  currentUserId = null;
  renderedMessageIds.clear();
  profileNameCache.clear();
}
function showMember() { loginView.classList.add("hidden"); memberView.classList.remove("hidden"); }
function showLounge() {
  chatView.classList.add("hidden");
  videoView.classList.add("hidden");
  loungeCard.classList.remove("hidden");
}
function showChat() {
  loungeCard.classList.add("hidden");
  videoView.classList.add("hidden");
  chatView.classList.remove("hidden");
  loadChatMessages();
}
function showVideo() {
  loungeCard.classList.add("hidden");
  chatView.classList.add("hidden");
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

function renderOnlineMembers() {
  if (!onlineMembers || !loungeChannel) return;
  const byUser = new Map();
  for (const [key, entries] of Object.entries(loungeChannel.presenceState())) {
    if (!Array.isArray(entries) || !entries.length) continue;
    const entry = entries[entries.length - 1], id = entry.user_id || key;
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
    const item = document.createElement("div"), avatar = document.createElement("span");
    item.className = "online-member"; avatar.className = "online-avatar";
    avatar.textContent = (person.display_name.trim()[0] || "?").toLocaleUpperCase("de");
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
function renderChatMessage(message, senderName) {
  if (!chatMessages || renderedMessageIds.has(String(message.id))) return;
  renderedMessageIds.add(String(message.id));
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
  bubble.append(sender, body, time); row.append(bubble); chatMessages.append(row);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}
async function getSenderName(userId) {
  if (profileNameCache.has(userId)) return profileNameCache.get(userId);
  if (userId === currentUserId && currentProfile?.display_name) return currentProfile.display_name;
  const { data, error } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  const name = !error && data?.display_name ? data.display_name : "Mitglied";
  profileNameCache.set(userId, name); return name;
}
async function displayIncomingMessage(message) {
  if (!message || renderedMessageIds.has(String(message.id))) return;
  renderChatMessage(message, await getSenderName(message.sender_id));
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
    const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", senderIds);
    for (const profile of profiles || []) profileNameCache.set(profile.id, profile.display_name || "Mitglied");
  }
  for (const message of messages) renderChatMessage(message, profileNameCache.get(message.sender_id) || "Mitglied");
  chatMessageStatus.textContent = messages.length ? "Die letzten 100 Nachrichten werden angezeigt." : "Noch keine Nachrichten. Schreibe die erste Nachricht!";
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
async function startLoungePresence(session, profile) {
  await stopLoungePresence();
  if (!supabase || !session?.user?.id || profile?.status !== "approved") return;
  currentUserId = session.user.id;
  profileNameCache.set(currentUserId, profile.display_name || "Mitglied");
  loungeConnection.textContent = "Verbinde …";
  const channel = supabase.channel("sarya-lounge", { config: { private: true, presence: { key: session.user.id } } });
  loungeChannel = channel;
  channel.on("presence", { event: "sync" }, renderOnlineMembers);
  channel.on("presence", { event: "join" }, renderOnlineMembers);
  channel.on("presence", { event: "leave" }, renderOnlineMembers);
  channel.on("postgres_changes", { event: "INSERT", schema: "public", table: "lounge_messages" }, (payload) => {
    if (payload.new) displayIncomingMessage(payload.new);
  });
  channel.subscribe(async (status, error) => {
    if (loungeChannel !== channel) return;
    if (status === "SUBSCRIBED") {
      loungeConnection.textContent = "Online";
      const { error: trackError } = await channel.track({
        user_id: session.user.id, display_name: profile.display_name || "Mitglied",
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
      $("#video-switch-camera-button").classList.add("hidden");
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

    // Lokale Kamera direkt an die eigene Teilnehmer-Kachel binden.
    const localVideoPublication = [...room.localParticipant.trackPublications.values()]
      .find((publication) => publication.kind === Track.Kind.Video);
    if (localVideoPublication?.track) {
      attachVideo(localVideoPublication.track, room.localParticipant, true);
    }
    micEnabled = true; cameraEnabled = true;
    videoJoinButton.classList.add("hidden"); videoJoinButton.disabled = false;
    videoLeaveButton.classList.remove("hidden"); videoMicButton.classList.remove("hidden"); videoCameraButton.classList.remove("hidden");
    $("#video-switch-camera-button").classList.remove("hidden");
    $("#video-switch-camera-button").textContent = "🔄 Rückkamera verwenden";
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
    $("#video-switch-camera-button").classList.add("hidden");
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
        video.srcObject = null;
        video.remove();
      });
      tile.placeholder.classList.remove("hidden");
      videoCameraButton.textContent = "🚫 Kamera einschalten";
      setVideoStatus("Kamera ist ausgeschaltet.");
    }
  } catch (error) {
    setVideoStatus(`Kamera konnte nicht geändert werden: ${error.message}`);
  } finally {
    videoCameraButton.disabled = false;
  }
}


async function switchVideoCamera() {
  if (!livekitRoom || !cameraEnabled) {
    setVideoStatus("Schalte zuerst die Kamera ein.");
    return;
  }

  const publication = [...livekitRoom.localParticipant.trackPublications.values()]
    .find((item) => item.kind === Track.Kind.Video);

  if (!publication?.track) {
    setVideoStatus("Der lokale Kamerastream ist nicht verfügbar.");
    return;
  }

  const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
  const switchButton = $("#video-switch-camera-button");
  if (switchButton) switchButton.disabled = true;

  try {
    await publication.track.restartTrack({ facingMode: nextFacingMode });
    cameraFacingMode = nextFacingMode;

    const label = cameraFacingMode === "user" ? "Frontkamera" : "Rückkamera";
    setVideoStatus(`${label} ist aktiv.`);
    if (switchButton) {
      switchButton.textContent = cameraFacingMode === "user"
        ? "🔄 Rückkamera verwenden"
        : "🔄 Frontkamera verwenden";
    }

    attachVideo(publication.track, livekitRoom.localParticipant, true);
  } catch (error) {
    setVideoStatus(`Kamera konnte nicht gewechselt werden: ${error.message}`);
  } finally {
    if (switchButton) switchButton.disabled = false;
  }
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
      .select("display_name, role, status").eq("id", session.user.id).single();
    if (error || !profile) {
      currentProfile = null; memberStatus.textContent = "Dein Profil konnte nicht geladen werden.";
      memberMessage.textContent = error?.message ?? "Kein Profil gefunden."; return;
    }
    currentProfile = profile; welcomeTitle.textContent = `Hallo, ${profile.display_name}`;
    if (profile.status === "approved") {
      memberStatus.textContent = profile.role === "admin" ? "Administrator · Zugang freigeschaltet" : "Mitglied · Zugang freigeschaltet";
      loungeCard.classList.remove("hidden"); memberMessage.textContent = "";
      if (profile.role === "admin") { adminView.classList.remove("hidden"); await loadMembers(); }
      await startLoungePresence(session, profile);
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
$("#logout-button").addEventListener("click", async () => {
  await leaveVideoRoom(); await stopLoungePresence();
  if (supabase) await supabase.auth.signOut();
  showLogin("Du wurdest abgemeldet.");
});
$("#refresh-members").addEventListener("click", loadMembers);
$("#open-chat-button").addEventListener("click", showChat);
$("#back-to-lounge-button").addEventListener("click", showLounge);
chatMessageForm.addEventListener("submit", sendChatMessage);
$("#open-video-button").addEventListener("click", showVideo);
$("#back-from-video-button").addEventListener("click", showLounge);
videoJoinButton.addEventListener("click", joinVideoRoom);
videoLeaveButton.addEventListener("click", leaveVideoRoom);
videoMicButton.addEventListener("click", toggleVideoMic);
videoCameraButton.addEventListener("click", toggleVideoCamera);
$("#video-switch-camera-button").addEventListener("click", switchVideoCamera);

if (supabase) {
  const { data: { session } } = await supabase.auth.getSession();
  await renderSession(session);
  supabase.auth.onAuthStateChange((_event, session) => queueMicrotask(() => renderSession(session)));
}
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
