import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountSupportWidget } from "../../client/widget.js";

const capabilities = { mode: "support", actionsEnabled: false, sessionRequired: true };
const retryDelay = 2500;
const attemptTimeout = 15000;

// Small DOM fixture for the client entry points, without layout or a browser process.
class Element extends EventTarget {
  children = [];
  dataset = {};
  attributes = new Map();
  ownText = "";

  get textContent() {
    return this.ownText + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.ownText = value;
    this.children = [];
  }

  get firstChild() {
    return this.children[0];
  }

  appendChild(child) {
    child.parent = this;
    this.children.push(child);
  }

  removeChild(child) {
    this.children = this.children.filter((element) => element !== child);
  }

  remove() {
    this.parent?.removeChild(this);
  }

  findById(id) {
    if (this.id === id) return this;
    return this.children.map((child) => child.findById(id)).find(Boolean);
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  focus() {}
  scrollTo() {}
}

function installDocument(ids = []) {
  const body = new Element();
  for (const id of ids) body.appendChild(Object.assign(new Element(), { id }));
  const document = Object.assign(new EventTarget(), {
    readyState: "loading",
    body,
    head: new Element(),
    createElement: () => new Element(),
    getElementById: (id) => body.findById(id) ?? null,
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const window = Object.assign(new EventTarget(), {
    location: { hash: "" },
    matchMedia: () => ({ matches: true })
  });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", window);
  return { document, window };
}

function mockSessionRequests(replies = {}) {
  return vi.fn(async (path, init) => {
    if (path === "/health") return Response.json({ status: "healthy" });
    if (path !== "/capabilities" && path !== "/session") throw new Error(`Unexpected request: ${path}`);
    const next = replies[path]?.shift();
    if (typeof next === "function") return next(init);
    const status = next ?? (path === "/capabilities" ? 200 : 204);
    if (path === "/capabilities" && status === 200) return Response.json(capabilities);
    return new Response(null, { status });
  });
}

function sessionCalls(fetchMock) {
  return fetchMock.mock.calls.filter(([path]) => path !== "/health");
}

function sessionPaths(fetchMock) {
  return sessionCalls(fetchMock).map(([path]) => path);
}

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function startConsole(fetchMock) {
  const { document, window } = installDocument([
    "input", "chat-messages", "send-btn", "connection-status-text", "mode-badge"
  ]);
  vi.stubGlobal("fetch", fetchMock);
  const { initConsole } = await import("../../client/app.js");
  initConsole();
  return {
    input: document.getElementById("input"),
    send: document.getElementById("send-btn"),
    mode: document.getElementById("mode-badge"),
    transcript: document.getElementById("chat-messages"),
    status: document.getElementById("connection-status-text"),
    dispose: () => window.dispatchEvent(new Event("pagehide"))
  };
}

function startWidget(fetchMock) {
  const { document } = installDocument();
  const widget = mountSupportWidget({ fetchImpl: fetchMock });
  widget.open();
  return {
    input: document.getElementById("sg-widget-input"),
    send: document.getElementById("sg-widget-send"),
    mode: document.getElementById("sg-widget-mode-badge"),
    transcript: document.getElementById("sg-widget-messages"),
    dispose: widget.destroy
  };
}

describe.each([
  { surface: "console", start: startConsole },
  { surface: "widget", start: startWidget }
])("$surface cold start", ({ start }) => {
  let ui;
  afterEach(() => ui?.dispose());

  it("enables chat after one successful bootstrap on a warm backend", async () => {
    const fetchMock = mockSessionRequests();
    ui = await start(fetchMock);
    await vi.advanceTimersByTimeAsync(0);

    expect(sessionPaths(fetchMock)).toEqual(["/capabilities", "/session"]);
    expect(sessionCalls(fetchMock)[1][1]).toMatchObject({ method: "POST", credentials: "same-origin" });
    expect(ui.input.disabled).toBe(false);
    expect(ui.send.disabled).toBe(false);
  });

  it("waits between gateway errors and resumes after a session retry", async () => {
    const fetchMock = mockSessionRequests({
      "/capabilities": [502, 503, 200],
      "/session": [504, 204]
    });
    ui = await start(fetchMock);
    await vi.advanceTimersByTimeAsync(0);

    expect(sessionPaths(fetchMock)).toEqual(["/capabilities"]);
    expect(ui.input.placeholder).toMatch(/^Waking assistant/);
    if (ui.status) expect(ui.status.textContent).toBe("Waking assistant…");
    expect(ui.input.disabled).toBe(true);
    expect(ui.send.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(retryDelay - 1);
    expect(sessionPaths(fetchMock)).toEqual(["/capabilities"]);

    await vi.advanceTimersByTimeAsync(1 + retryDelay * 2);
    expect(sessionPaths(fetchMock)).toEqual([
      "/capabilities", "/capabilities", "/capabilities", "/session", "/capabilities", "/session"
    ]);
    expect(ui.input.disabled).toBe(false);
    expect(ui.send.disabled).toBe(false);
    expect(ui.input.placeholder).not.toMatch(/Waking assistant/);
    expect(ui.mode.textContent).toBe("Support");
  });

  it.each(["/capabilities", "/session"])("stops after three retries when %s stays unavailable", async (path) => {
    const fetchMock = mockSessionRequests({ [path]: [503, 503, 503, 503] });
    ui = await start(fetchMock);
    // The mock succeeds once these replies are exhausted, so an extra retry would enable the input.
    await vi.advanceTimersByTimeAsync(retryDelay * 5);

    const attempt = path === "/session" ? ["/capabilities", "/session"] : ["/capabilities"];
    expect(sessionPaths(fetchMock)).toEqual([...attempt, ...attempt, ...attempt, ...attempt]);
    expect(ui.input.disabled).toBe(true);
    expect(ui.mode.textContent).toBe("Unavailable");
    expect(ui.transcript.textContent).toMatch(/retry initialization|reset session/i);
  });

  it.each([
    ["/capabilities", 429],
    ["/capabilities", 500],
    ["/session", 403],
    ["/session", 500]
  ])("does not retry %s after HTTP %i", async (path, status) => {
    const fetchMock = mockSessionRequests({ [path]: [status] });
    ui = await start(fetchMock);
    await vi.advanceTimersByTimeAsync(retryDelay * 4);

    expect(sessionPaths(fetchMock)).toEqual(path === "/session" ? ["/capabilities", "/session"] : ["/capabilities"]);
    expect(ui.input.disabled).toBe(true);
    expect(ui.mode.textContent).toBe("Unavailable");
  });

  it("does not retry a network rejection without a gateway response", async () => {
    const fetchMock = mockSessionRequests({
      "/capabilities": [() => Promise.reject(new TypeError("network unavailable"))]
    });
    ui = await start(fetchMock);
    await vi.advanceTimersByTimeAsync(retryDelay * 4);

    expect(sessionPaths(fetchMock)).toEqual(["/capabilities"]);
    expect(ui.send.disabled).toBe(true);
    expect(ui.transcript.textContent).toContain("network unavailable");
  });

  it("gives a retry its own deadline and clears the timer for the failed attempt", async () => {
    const fetchMock = mockSessionRequests({
      "/capabilities": [
        () => new Promise((resolve) => setTimeout(() => resolve(new Response(null, { status: 504 })), 14000)),
        ({ signal }) => new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        })
      ]
    });
    ui = await start(fetchMock);
    await vi.advanceTimersByTimeAsync(14000 + retryDelay);
    const [[, first], [, second]] = sessionCalls(fetchMock);
    expect(first.signal.aborted).toBe(false);
    expect(second.signal).not.toBe(first.signal);

    await vi.advanceTimersByTimeAsync(attemptTimeout - 1);
    expect(second.signal.aborted).toBe(false);
    expect(ui.transcript.textContent).not.toMatch(/timed out/i);

    await vi.advanceTimersByTimeAsync(1 + retryDelay);
    expect(second.signal.aborted).toBe(true);
    expect(ui.transcript.textContent).toMatch(/session initialization timed out/i);
    expect(sessionPaths(fetchMock)).toEqual(["/capabilities", "/capabilities"]);
  });
});

it("does not restart widget bootstrap when the widget is destroyed during backoff", async () => {
  const fetchMock = mockSessionRequests({ "/capabilities": [503] });
  const widget = await startWidget(fetchMock);
  await vi.advanceTimersByTimeAsync(0);
  expect(widget.input.placeholder).toMatch(/^Waking assistant/);

  widget.dispose();
  await vi.advanceTimersByTimeAsync(retryDelay);
  expect(document.getElementById("sg-widget-root")).toBeNull();
  expect(sessionPaths(fetchMock)).toEqual(["/capabilities"]);
});

describe("landing health warmup", () => {
  it.each([
    ["is pending", () => new Promise(() => {})],
    ["rejects", () => Promise.reject(new TypeError("offline"))],
    ["throws synchronously", () => { throw new TypeError("fetch unavailable"); }]
  ])("initializes navigation even when the warmup %s", async (_case, response) => {
    const { window } = installDocument();
    const listen = vi.spyOn(window, "addEventListener");
    const fetchMock = vi.fn(response);
    vi.stubGlobal("fetch", fetchMock);
    const { initLanding } = await import("../../client/landing.js");
    initLanding();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/health", {
      method: "GET", credentials: "omit", cache: "no-store"
    });
    expect(listen).toHaveBeenCalledWith("popstate", expect.any(Function));
  });
});
