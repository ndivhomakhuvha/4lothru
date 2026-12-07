import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Database } from "./db.js";
import { createSession, newId } from "./auth.js";
import { createWorkspace } from "./workspaces.js";

export const SSO_COOKIE = "4lothru_sso";
const SSO_TTL_MS = 10 * 60 * 1000;

export interface SsoConfig {
  issuer?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  name?: string;
  scopes?: string;
}

export interface SsoIdentity {
  subject: string;
  email: string;
  name: string | null;
}

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface StatePayload {
  state: string;
  nonce: string;
  exp: number;
}

export function ssoConfigFromEnv(env = process.env): SsoConfig {
  return {
    issuer: env.OIDC_ISSUER,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET,
    redirectUri: env.OIDC_REDIRECT_URI,
    name: env.OIDC_NAME ?? "SSO",
    scopes: env.OIDC_SCOPES ?? "openid email profile",
  };
}

export function ssoConfigured(config: SsoConfig): boolean {
  return Boolean(config.issuer && config.clientId && config.clientSecret && config.redirectUri);
}

let cachedDiscovery: { issuer: string; value: Promise<Discovery> } | null = null;

async function discover(issuer: string): Promise<Discovery> {
  if (cachedDiscovery?.issuer !== issuer) {
    const value = fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`).then(async (response) => {
      if (!response.ok) throw new Error(`OIDC discovery failed with ${response.status}.`);
      return (await response.json()) as Discovery;
    });
    cachedDiscovery = { issuer, value };
  }
  return cachedDiscovery.value;
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function encodeState(payload: StatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

function decodeState(value: string, secret: string): StatePayload | null {
  const [body, signature] = value.split(".");
  if (!body || !signature) return null;
  const expected = sign(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StatePayload;
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

export async function startSso(
  config: SsoConfig,
  secret: string,
): Promise<{ url: string; cookie: string; secure: boolean }> {
  if (!ssoConfigured(config)) throw new Error("SSO is not configured.");
  const discovery = await discover(config.issuer!);
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const secure = config.redirectUri!.startsWith("https://");
  const cookie = `${SSO_COOKIE}=${encodeURIComponent(
    encodeState({ state, nonce, exp: Date.now() + SSO_TTL_MS }, secret),
  )}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SSO_TTL_MS / 1000)}${secure ? "; Secure" : ""}`;

  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set("client_id", config.clientId!);
  url.searchParams.set("redirect_uri", config.redirectUri!);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", config.scopes ?? "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);

  return { url: url.toString(), cookie, secure };
}

export async function completeSso(
  db: Database,
  config: SsoConfig,
  secret: string,
  code: string,
  state: string,
  stateCookie: string | undefined,
): Promise<{ userId: string; sessionId: string; isNewUser: boolean }> {
  if (!ssoConfigured(config)) throw new Error("SSO is not configured.");
  const payload = stateCookie ? decodeState(stateCookie, secret) : null;
  if (!payload || payload.state !== state) throw new Error("SSO state is invalid or expired.");

  const discovery = await discover(config.issuer!);
  const response = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri!,
      client_id: config.clientId!,
      client_secret: config.clientSecret!,
    }),
  });
  if (!response.ok) throw new Error(`OIDC token exchange failed with ${response.status}.`);
  const tokens = (await response.json()) as { id_token?: string };
  if (!tokens.id_token) throw new Error("OIDC provider did not return an ID token.");

  const jwks = createRemoteJWKSet(new URL(discovery.jwks_uri));
  const verified = await jwtVerify(tokens.id_token, jwks, {
    issuer: config.issuer,
    audience: config.clientId,
  });
  const claims = verified.payload as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    preferred_username?: string;
    nonce?: string;
  };
  if (!claims.sub || !claims.email) throw new Error("OIDC provider did not return an email address.");
  if (claims.email_verified === false) throw new Error("OIDC provider marked the email as unverified.");
  if (claims.nonce !== payload.nonce) throw new Error("OIDC nonce did not match.");

  const identity: SsoIdentity = {
    subject: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: claims.name ?? claims.preferred_username ?? null,
  };

  const [existing] = await db.query<{ id: string }>("SELECT id FROM users WHERE email = $1 LIMIT 1", [
    identity.email,
  ]);

  let userId = existing?.id;
  let isNewUser = false;
  if (!userId) {
    userId = newId();
    await db.query("INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)", [
      userId,
      identity.email,
      identity.name,
      "sso$no-password",
    ]);
    await createWorkspace(db, userId, `${identity.name ?? identity.email.split("@")[0]}'s workspace`);
    isNewUser = true;
  }

  const sessionId = await createSession(db, userId);
  return { userId, sessionId, isNewUser };
}
