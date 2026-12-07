import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../index.js";
import {
  isValidWidgetCapabilities,
  describeWidgetMode,
  renderSafeMarkdown,
  WIDGET_STARTER_QUESTIONS
} from "../../client/widget.js";

describe("Floating Chat Widget Module (client/widget.js)", () => {
  it("validates capabilities contract strictly", () => {
    expect(isValidWidgetCapabilities({ mode: "demo", actionsEnabled: false, sessionRequired: true })).toBe(true);
    expect(isValidWidgetCapabilities({ mode: "support", actionsEnabled: false, sessionRequired: true })).toBe(true);
    expect(isValidWidgetCapabilities({ mode: "demo", actionsEnabled: true, sessionRequired: true })).toBe(false);
    expect(isValidWidgetCapabilities({ mode: "support", actionsEnabled: false, sessionRequired: false })).toBe(false);
    expect(isValidWidgetCapabilities({ mode: "unknown", actionsEnabled: false, sessionRequired: true })).toBe(false);
    expect(isValidWidgetCapabilities(null)).toBe(false);
  });

  it("maps honest mode badges and disclosures for demo, support, and unavailable states", () => {
    const demo = describeWidgetMode("demo");
    expect(demo.badge).toBe("Demo");
    expect(demo.note).toMatch(/simulated answers/i);

    const support = describeWidgetMode("support");
    expect(support.badge).toBe("Support");
    expect(support.note).toMatch(/automated actions unavailable/i);

    const unavailable = describeWidgetMode("unavailable");
    expect(unavailable.badge).toBe("Unavailable");
  });

  it("exposes 3 starter FAQ questions aligned with knowledge.txt and demo fixtures", () => {
    expect(WIDGET_STARTER_QUESTIONS).toHaveLength(3);
    expect(WIDGET_STARTER_QUESTIONS.join(" ")).toMatch(/returns/i);
    expect(WIDGET_STARTER_QUESTIONS.join(" ")).toMatch(/shipping/i);
    expect(WIDGET_STARTER_QUESTIONS.join(" ")).toMatch(/hours/i);
  });

  it("sanitizes Markdown when marked and DOMPurify are available", () => {
    const mockMarked = { parse: (md) => `<p>${md}</p><script>alert(1)</script>` };
    const mockPurify = { sanitize: (html) => html.replace(/<script>.*<\/script>/g, "") };

    const result = renderSafeMarkdown("**14 days**", { marked: mockMarked, DOMPurify: mockPurify });
    expect(result.html).toBe("<p>**14 days**</p>");
    expect(result.html).not.toContain("<script>");
  });

  it("fails closed to literal text when DOMPurify is missing or throws", () => {
    const mockMarked = { parse: () => "<img src=x onerror=alert(1)>" };

    const missingPurify = renderSafeMarkdown("<script>alert(1)</script>", { marked: mockMarked, DOMPurify: undefined });
    expect(missingPurify.html).toBeNull();
    expect(missingPurify.text).toBe("<script>alert(1)</script>");

    const throwingPurify = renderSafeMarkdown("unsafe", {
      marked: mockMarked,
      DOMPurify: { sanitize: () => { throw new Error("sanitizer failure"); } }
    });
    expect(throwingPurify.html).toBeNull();
    expect(throwingPurify.text).toBe("unsafe");
  });

  it("serves /widget.js and /widget.css as static assets with proper MIME types", async () => {
    const jsRes = await request(app).get("/widget.js");
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers["content-type"]).toMatch(/javascript/);

    const cssRes = await request(app).get("/widget.css");
    expect(cssRes.status).toBe(200);
    expect(cssRes.headers["content-type"]).toMatch(/text\/css/);
  });
});
