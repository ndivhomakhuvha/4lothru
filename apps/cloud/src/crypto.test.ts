import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto.js";

describe("workspace database secrets", () => {
  it("round-trips a connection string with authenticated encryption", () => {
    const secret = "a-long-workspace-database-secret";
    const value = "postgres://user:password@db.example.com:5432/4lothru";

    const encrypted = encryptSecret(value, secret);

    expect(encrypted).not.toContain("password");
    expect(encryptSecret(value, secret)).not.toBe(encrypted);
    expect(decryptSecret(encrypted, secret)).toBe(value);
  });

  it("rejects the wrong secret", () => {
    const encrypted = encryptSecret("postgres://user:password@host/db", "secret-one");
    expect(() => decryptSecret(encrypted, "secret-two")).toThrow();
  });
});
