import { describe, expect, it } from "vitest";
import { clearSessionCookie, hashPassword, parseCookies, sessionCookie, verifyPassword } from "./auth.js";

describe("password hashing", () => {
  it("verifies the original password and rejects another", () => {
    const stored = hashPassword("correct horse battery staple");

    expect(stored).toMatch(/^scrypt\$/);
    expect(verifyPassword("correct horse battery staple", stored)).toBe(true);
    expect(verifyPassword("wrong password", stored)).toBe(false);
  });

  it("rejects malformed stored hashes", () => {
    expect(verifyPassword("anything", "not-a-hash")).toBe(false);
  });
});

describe("cookies", () => {
  it("parses cookies and builds secure session cookies", () => {
    expect(parseCookies("a=1; 4lothru_session=abc%3D123; b=2")).toEqual({
      a: "1",
      "4lothru_session": "abc=123",
      b: "2",
    });

    const cookie = sessionCookie("abc", true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(clearSessionCookie(true)).toContain("Max-Age=0");
  });
});
