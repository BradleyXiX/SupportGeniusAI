import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

describe("Express proxy hop configuration", () => {
  let server;

  beforeAll(async () => {
    vi.stubEnv("TRUST_PROXY_HOPS", "2");
    try {
      server = await import("../app.js");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  afterAll(async () => {
    await server?.cleanup();
  });

  function requestIp(app) {
    // Browser -> CDN -> hosting proxy -> Express (documentation IP ranges).
    return Object.assign(Object.create(app.request), {
      app,
      socket: { remoteAddress: "192.0.2.10" },
      headers: { "x-forwarded-for": "203.0.113.20, 198.51.100.30" }
    }).ip;
  }

  it("uses the configured two hops to resolve the browser IP", () => {
    expect(requestIp(server.app)).toBe("203.0.113.20");
  });

  it.each([
    [1, "198.51.100.30"],
    [0, "192.0.2.10"]
  ])("honors an explicit %i-hop override", (trustProxyHops, ip) => {
    const instance = server.createApp({ trustProxyHops });
    expect(requestIp(instance.app)).toBe(ip);
  });
});
