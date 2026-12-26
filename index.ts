
import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          };

          function jsonResponse(data: unknown, status = 200) {
            return new Response(JSON.stringify(data), {
                status,
                    headers: {
                          ...corsHeaders,
                                "Content-Type": "application/json",
                                    },
                                      });
                                      }

                                      Deno.serve(async (req) => {
                                        if (req.method === "OPTIONS") {
                                            return new Response("ok", { headers: corsHeaders });
                                              }

                                                if (req.method !== "POST") {
                                                    return jsonResponse({ error: "Methode nicht erlaubt" }, 405);
                                                      }

                                                        try {
                                                            const authorization = req.headers.get("Authorization");

                                                                if (!authorization?.startsWith("Bearer ")) {
                                                                      return jsonResponse({ error: "Anmeldung erforderlich" }, 401);
                                                                          }

                                                                              const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
                                                                                  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
                                                                                      const livekitUrl = Deno.env.get("LIVEKIT_URL");
                                                                                          const livekitApiKey = Deno.env.get("LIVEKIT_API_KEY");
                                                                                              const livekitApiSecret = Deno.env.get("LIVEKIT_API_SECRET");

                                                                                                  if (!livekitUrl || !livekitApiKey || !livekitApiSecret) {
                                                                                                        return jsonResponse(
                                                                                                                { error: "LiveKit-Konfiguration fehlt" },
                                                                                                                        500
                                                                                                                              );
                                                                                                                                  }

                                                                                                                                      const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: authorization,
      },
    },
  },
);

                                                                                                                                                                                                          const jwt = authorization.substring("Bearer ".length);
                                                                                                                                                                                                              const { data: authData, error: authError } =
                                                                                                                                                                                                                    await supabase.auth.getUser(jwt);

                                                                                                                                                                                                                        if (authError || !authData.user) {
                                                                                                                                                                                                                              return jsonResponse({ error: "Ungültige Anmeldung" }, 401);
                                                                                                                                                                                                                                  }

                                                                                                                                                                                                                                      const user = authData.user;

                                                                                                                                                                                                                                          const { data: profile, error: profileError } = await supabase
                                                                                                                                                                                                                                                .from("profiles")
                                                                                                                                                                                                                                                      .select("display_name, status")
                                                                                                                                                                                                                                                            .eq("id", user.id)
                                                                                                                                                                                                                                                                  .single();

                                                                                                                                                                                                                                                                      if (profileError || !profile || profile.status !== "approved") {
                                                                                                                                                                                                                                                                            return jsonResponse(
                                                                                                                                                                                                                                                                                    { error: "Mitglied nicht freigeschaltet" },
                                                                                                                                                                                                                                                                                            403
                                                                                                                                                                                                                                                                                                  );
                                                                                                                                                                                                                                                                                                      }

                                                                                                                                                                                                                                                                                                          const roomName = "sarya-house-party";
                                                                                                                                                                                                                                                                                                              const displayName = profile.display_name || "SARYA Mitglied";

                                                                                                                                                                                                                                                                                                                  const token = new AccessToken(
                                                                                                                                                                                                                                                                                                                        livekitApiKey,
                                                                                                                                                                                                                                                                                                                              livekitApiSecret,
                                                                                                                                                                                                                                                                                                                                    {
                                                                                                                                                                                                                                                                                                                                            identity: user.id,
                                                                                                                                                                                                                                                                                                                                                    name: displayName,
                                                                                                                                                                                                                                                                                                                                                            ttl: "1h",
                                                                                                                                                                                                                                                                                                                                                                  }
                                                                                                                                                                                                                                                                                                                                                                      );

                                                                                                                                                                                                                                                                                                                                                                          token.addGrant({
                                                                                                                                                                                                                                                                                                                                                                                roomJoin: true,
                                                                                                                                                                                                                                                                                                                                                                                      room: roomName,
                                                                                                                                                                                                                                                                                                                                                                                            canPublish: true,
                                                                                                                                                                                                                                                                                                                                                                                                  canSubscribe: true,
                                                                                                                                                                                                                                                                                                                                                                                                        canPublishData: true,
                                                                                                                                                                                                                                                                                                                                                                                                            });

                                                                                                                                                                                                                                                                                                                                                                                                                const accessToken = await token.toJwt();

                                                                                                                                                                                                                                                                                                                                                                                                                    return jsonResponse({
                                                                                                                                                                                                                                                                                                                                                                                                                          serverUrl: livekitUrl,
                                                                                                                                                                                                                                                                                                                                                                                                                                token: accessToken,
                                                                                                                                                                                                                                                                                                                                                                                                                                      roomName,
                                                                                                                                                                                                                                                                                                                                                                                                                                          });
                                                                                                                                                                                                                                                                                                                                                                                                                                            } catch (error) {
                                                                                                                                                                                                                                                                                                                                                                                                                                                console.error("LiveKit Token Fehler:", error);

                                                                                                                                                                                                                                                                                                                                                                                                                                                    return jsonResponse(
                                                                                                                                                                                                                                                                                                                                                                                                                                                          { error: "Videochat-Zugang konnte nicht erstellt werden" },
                                                                                                                                                                                                                                                                                                                                                                                                                                                                500
                                                                                                                                                                                                                                                                                                                                                                                                                                                                    );
                                                                                                                                                                                                                                                                                                                                                                                                                                                                      }
                                                                                                                                                                                                                                                                                                                                                                                                                                                                      });
                                                                                                                                                                                                                                                                                                                                                                                                                                                                      