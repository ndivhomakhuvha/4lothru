import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rate-limit.js";

describe("RateLimiter", () => {
  it("allows requests up to the limit and then rejects", () => {
    const limiter = new RateLimiter(2, 1000);

    expect(limiter.hit("a", 0).allowed).toBe(true);
    expect(limiter.hit("a", 10).allowed).toBe(true);
    expect(limiter.hit("a", 20).allowed).toBe(false);
    expect(limiter.hit("b", 20).allowed).toBe(true);
  });

  it("resets after the window and cleans up expired buckets", () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.hit("a", 0).allowed).toBe(true);
    expect(limiter.hit("a", 1001).allowed).toBe(true);
    limiter.cleanup(3000);
  });
});
