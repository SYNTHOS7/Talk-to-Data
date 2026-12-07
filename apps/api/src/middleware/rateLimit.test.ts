import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "./rateLimit.js";

function makeReq(ip: string) {
  return { ip, socket: { remoteAddress: ip } } as never;
}

function makeRes() {
  const headers = new Map<string, string>();
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const setHeader = vi.fn((k: string, v: string) => {
    headers.set(k, v);
  });
  return { res: { status, setHeader } as never, status, json, headers };
}

describe("createRateLimiter", () => {
  it("allows requests within window and blocks excess requests with 429", () => {
    let clock = 1000;
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      now: () => clock,
    });

    const next = vi.fn();
    const r1 = makeRes();
    limiter(makeReq("1.2.3.4"), r1.res, next);
    limiter(makeReq("1.2.3.4"), r1.res, next);
    expect(next).toHaveBeenCalledTimes(2);

    const r3 = makeRes();
    limiter(makeReq("1.2.3.4"), r3.res, next);
    expect(r3.status).toHaveBeenCalledWith(429);
    expect(r3.headers.get("Retry-After")).toBe("60");

    // Different IP is unaffected
    limiter(makeReq("5.6.7.8"), r1.res, next);
    expect(next).toHaveBeenCalledTimes(3);

    // Original IP resets after window passes
    clock += 60_001;
    limiter(makeReq("1.2.3.4"), r1.res, next);
    expect(next).toHaveBeenCalledTimes(4);
  });
});
