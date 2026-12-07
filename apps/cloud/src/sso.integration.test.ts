// @vitest-environment node
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { createDatabase, migrate, type Database } from "./db.js";
import { SCHEMA_STATEMENTS } from "./schema.js";
import { completeSso, startSso } from "./sso.js";

let idp: Server;
let issuer: string;
let db: Database;
let jwk: JWK;
let privateKey: CryptoKey;
let nonce = "";
const config = {
  issuer: "",
  clientId: "test-client",
  clientSecret: "test-secret",
  redirectUri: "http://localhost:5173/api/auth/sso/callback",
  name: "Test SSO",
};

beforeAll(async () => {
  const keys = await generateKeyPair("RS256");
  privateKey = keys.privateKey;
  jwk = { ...(await exportJWK(keys.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };

  idp = createServer((req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    res.setHeader("Content-Type", "application/json");
    if (url.pathname === "/.well-known/openid-configuration") {
      res.end(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        }),
      );
      return;
    }
    if (url.pathname === "/jwks") {
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (url.pathname === "/token") {
      void new SignJWT({
        email: "sso@example.com",
        email_verified: true,
        name: "SSO User",
        nonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer(issuer)
        .setAudience(config.clientId)
        .setSubject("sso-user-1")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey)
        .then((token) => res.end(JSON.stringify({ id_token: token })));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });

  await new Promise<void>((resolve) => idp.listen(0, "127.0.0.1", resolve));
  const address = idp.address() as AddressInfo;
  issuer = `http://127.0.0.1:${address.port}`;
  config.issuer = issuer;

  db = await createDatabase({ memory: true });
  await migrate(db, SCHEMA_STATEMENTS);
});

afterAll(async () => {
  await new Promise<void>((resolve) => idp.close(() => resolve()));
  await db.close();
});

describe("OIDC callback", () => {
  it("exchanges a code, verifies the ID token, and creates a user and workspace", async () => {
    const started = await startSso(config, "state-secret");
    const authorization = new URL(started.url);
    const state = authorization.searchParams.get("state")!;
    nonce = authorization.searchParams.get("nonce")!;
    const stateCookie = decodeURIComponent(started.cookie.split(";")[0]!.split("=")[1]!);

    const result = await completeSso(db, config, "state-secret", "test-code", state, stateCookie);

    expect(result.isNewUser).toBe(true);
    const [user] = await db.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [result.userId]);
    expect(user?.email).toBe("sso@example.com");
    const [workspace] = await db.query<{ id: string }>(
      "SELECT workspace_id AS id FROM memberships WHERE user_id = $1",
      [result.userId],
    );
    expect(workspace?.id).toBeTruthy();
    const [session] = await db.query<{ id: string }>("SELECT id FROM sessions WHERE id = $1", [result.sessionId]);
    expect(session?.id).toBe(result.sessionId);
  });

  it("rejects a mismatched state", async () => {
    const started = await startSso(config, "state-secret");
    const stateCookie = decodeURIComponent(started.cookie.split(";")[0]!.split("=")[1]!);
    await expect(completeSso(db, config, "state-secret", "code", "wrong-state", stateCookie)).rejects.toThrow(
      /state/i,
    );
  });
});
