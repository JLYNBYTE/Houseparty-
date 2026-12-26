import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const loginView = document.querySelector("#login-view");
const memberView = document.querySelector("#member-view");
const loginForm = document.querySelector("#login-form");
const loginButton = document.querySelector("#login-button");
const loginMessage = document.querySelector("#login-message");
const memberMessage = document.querySelector("#member-message");
const welcomeTitle = document.querySelector("#welcome-title");
const memberStatus = document.querySelector("#member-status");
const loungeCard = document.querySelector("#lounge-card");

const configured = SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_");
let supabase = null;

if (configured) {
  supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
} else {
  loginMessage.textContent = "Einrichtung fehlt noch: Bitte den Publishable Key in config.js eintragen.";
}

function showLogin(message = "") {
  loginView.classList.remove("hidden");
  memberView.classList.add("hidden");
  loginMessage.textContent = message;
}
function showMember() {
  loginView.classList.add("hidden");
  memberView.classList.remove("hidden");
}

async function renderSession(session) {
  if (!session) {
    showLogin();
    return;
  }

  showMember();
  memberMessage.textContent = "Profil wird geladen …";
  loungeCard.classList.add("hidden");

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("display_name, role, status")
    .eq("id", session.user.id)
    .single();

  if (error || !profile) {
    memberStatus.textContent = "Dein Profil konnte nicht geladen werden.";
    memberMessage.textContent = error?.message ?? "Kein Profil gefunden.";
    return;
  }

  welcomeTitle.textContent = `Hallo, ${profile.display_name}`;
  if (profile.status === "approved") {
    memberStatus.textContent = profile.role === "admin"
      ? "Administrator · Zugang freigeschaltet"
      : "Mitglied · Zugang freigeschaltet";
    loungeCard.classList.remove("hidden");
    memberMessage.textContent = "";
  } else if (profile.status === "pending") {
    memberStatus.textContent = "Deine Registrierung wartet auf die Freigabe durch den Administrator.";
    memberMessage.textContent = "Du kannst die Lounge erst nach der Freischaltung betreten.";
  } else {
    memberStatus.textContent = "Dein Zugang ist derzeit gesperrt.";
    memberMessage.textContent = "Bitte wende dich an den Administrator.";
  }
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

  const email = document.querySelector("#email").value.trim();
  const password = document.querySelector("#password").value;

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  loginButton.disabled = false;
  loginButton.textContent = "Anmelden";

  if (error) {
    loginMessage.textContent = "Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort prüfen.";
    return;
  }
  await renderSession(data.session);
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  if (supabase) await supabase.auth.signOut();
  showLogin("Du wurdest abgemeldet.");
});

if (supabase) {
  const { data: { session } } = await supabase.auth.getSession();
  await renderSession(session);
  supabase.auth.onAuthStateChange((_event, session) => {
    // Supabase auth callback fires after the session changes.
    queueMicrotask(() => renderSession(session));
  });
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
