// ============================================================
//  gdrive — ShopFlow's connection to Google Drive (one for the whole workshop)
//
//  The Google client secret and the refresh token live only here and in the
//  private table gdrive_conn (RLS on, no policies). Browsers get short-lived
//  access tokens and talk to the Drive API themselves.
//
//  Every call carries a signed-in workshop user's token (workshop_me).
//  Actions (POST JSON):
//    { action: "status" }                          anyone in the workshop
//    { action: "token" }                           anyone in the workshop → { token, exp }
//    { action: "config", clientId, clientSecret }  admin / manager / shop
//    { action: "connect", code }                   admin / manager / shop (code from Google's popup)
//    { action: "disconnect" }                      admin / manager / shop
//  Deploy: supabase functions deploy gdrive --project-ref niveinyzkkwtreeeaziv
// ============================================================
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const ORIGINS = (Deno.env.get("WORKSHOP_ORIGINS") ?? "https://app.dedesbaldai.lt,https://gervdalius-droid.github.io").split(",");
const BOSS = ["admin", "manager", "shop"];

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const out = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return out(405, { error: "POST only" });

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return out(401, { error: "not signed in" });
  const asUser = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const { data: me } = await asUser.rpc("workshop_me");
  if (!me || !me[0]) return out(403, { error: "workshop members only" });
  const role = String(me[0].role || "");
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return out(400, { error: "bad JSON" }); }
  const row = async () => (await db.from("gdrive_conn").select("*").eq("id", 1).maybeSingle()).data as any || {};
  const save = (v: Record<string, unknown>) => db.from("gdrive_conn").upsert({ id: 1, ...v, updated_at: new Date().toISOString() });
  const boss = () => { if (!BOSS.includes(role)) throw Object.assign(new Error("Tik vadovams / managers only"), { status: 403 }); };

  try {
    switch (body.action) {
      case "status": {
        const r = await row();
        return out(200, { ok: true, clientId: r.client_id || "", hasSecret: !!r.client_secret, connected: !!r.refresh_token, account: r.account || "", connectedAt: r.connected_at || null });
      }
      case "config": {
        boss();
        const v: Record<string, unknown> = {};
        if (typeof body.clientId === "string") v.client_id = body.clientId.trim() || null;
        if (typeof body.clientSecret === "string" && body.clientSecret.trim()) v.client_secret = body.clientSecret.trim();
        const { error } = await save(v);
        if (error) throw error;
        return out(200, { ok: true });
      }
      case "connect": {
        boss();
        const r = await row();
        if (!r.client_id || !r.client_secret) throw new Error("Pirmiausia įrašykite Google Client ID ir Client secret");
        const res = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code: String(body.code || ""), client_id: r.client_id, client_secret: r.client_secret, redirect_uri: "postmessage", grant_type: "authorization_code" }),
        });
        const t = await res.json();
        if (!res.ok) throw new Error("Google: " + (t.error_description || t.error || res.status));
        if (!/auth\/drive(\s|$)/.test(String(t.scope || ""))) throw new Error("Google Drive leidimas nesuteiktas — prisijungdami pažymėkite „See, edit, create and delete all of your Google Drive files“");
        const refresh = t.refresh_token || r.refresh_token;
        if (!refresh) throw new Error("Google negrąžino ilgalaikio rakto. Atidarykite myaccount.google.com/permissions, pašalinkite ShopFlow prieigą ir prisijunkite dar kartą.");
        let account = "";
        try {
          const a = await fetch("https://www.googleapis.com/drive/v3/about?fields=user", { headers: { Authorization: "Bearer " + t.access_token } }).then((x) => x.json());
          account = a?.user?.emailAddress || a?.user?.displayName || "";
        } catch { /* name only */ }
        const { error } = await save({ refresh_token: refresh, access_token: t.access_token, access_exp: Date.now() + (t.expires_in || 3600) * 1000, account, connected_at: new Date().toISOString() });
        if (error) throw error;
        return out(200, { ok: true, account });
      }
      case "token": {
        const r = await row();
        if (!r.refresh_token) throw new Error("Google Drive neprijungtas — Nustatymai → Google Drive");
        if (r.access_token && +r.access_exp > Date.now() + 120000) return out(200, { ok: true, token: r.access_token, exp: +r.access_exp });
        const res = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: r.client_id, client_secret: r.client_secret, refresh_token: r.refresh_token, grant_type: "refresh_token" }),
        });
        const t = await res.json();
        if (!res.ok) {
          if (t.error === "invalid_grant") await save({ refresh_token: null, access_token: null, access_exp: null });
          throw new Error(t.error === "invalid_grant" ? "Google Drive prieiga baigėsi — prijunkite iš naujo (Nustatymai → Google Drive)" : "Google: " + (t.error_description || t.error));
        }
        const exp = Date.now() + (t.expires_in || 3600) * 1000;
        await save({ access_token: t.access_token, access_exp: exp, ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}) });
        return out(200, { ok: true, token: t.access_token, exp });
      }
      case "disconnect": {
        boss();
        const r = await row();
        if (r.refresh_token) await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(r.refresh_token), { method: "POST" }).catch(() => null);
        const { error } = await save({ refresh_token: null, access_token: null, access_exp: null, account: null, connected_at: null });
        if (error) throw error;
        return out(200, { ok: true });
      }
      default:
        return out(400, { error: "unknown action" });
    }
  } catch (e) {
    return out((e as any).status || 400, { error: (e as Error).message ?? String(e) });
  }
});
