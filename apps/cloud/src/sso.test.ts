import { afterEach, describe, expect, it, vi } from "vitest";
import { ssoConfigFromEnv, ssoConfigured, startSso } from "./sso.js";

const config = {
  issuer: "https://idp.example.com",
  clientId: "client-id",
  clientSecret: "client-secret",
  redirectUri: "https://guides.example.com/api/auth/sso/callback",
  name: "Example SSO",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SSO", () => {
  it("detects whether OIDC is configured", () => {
    expect(ssoConfigured(config)).toBe(true);
    expect(ssoConfigured(ssoConfigFromEnv({} as NodeJS.ProcessEnv))).toBe(false);
  });

  it("builds the authorization redirect and state cookie", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          authorization_endpoint: "https://idp.example.com/authorize",
          token_endpoint: "https://idp.example.com/token",
          jwks_uri: "https://idp.example.com/jwks",
        }),
      })),
    );

    const started = await startSso(config, "state-secret");
    const url = new URL(started.url);

    expect(url.origin + url.pathname).toBe("https://idp.example.com/authorize");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("nonce")).toBeTruthy();
    expect(started.cookie).toContain("HttpOnly");
    expect(started.cookie).toContain("Secure");
  });
});
