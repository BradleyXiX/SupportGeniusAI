// ==========================================================================
// SupportGenius AI — Live Widget Placement Preview Controller
// Pure ES Module • Strict CSP Compliant • Zero Inline Scripts or Handlers
// ==========================================================================

const RESET_FEEDBACK_DELAY_MS = 2500;

async function copyTextSafe(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection fallback
    }
  }

  try {
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.className = "sg-sr-only";
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand("copy");
    temp.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function initWidgetDemoPage() {
  const copyBtn = document.getElementById("copy-snippet-btn");
  const codeEl = document.getElementById("integration-snippet-code");
  const statusEl = document.getElementById("copy-snippet-status");
  const openWidgetCta = document.getElementById("open-widget-cta");

  let resetTimer = null;

  if (copyBtn && codeEl) {
    copyBtn.addEventListener("click", async () => {
      const snippet = codeEl.textContent?.trim() || "";
      if (!snippet) return;

      const copied = await copyTextSafe(snippet);
      if (resetTimer) {
        clearTimeout(resetTimer);
      }

      if (copied) {
        copyBtn.textContent = "Copied!";
        if (statusEl) {
          statusEl.textContent = "Integration snippet copied to clipboard.";
        }
      } else {
        copyBtn.textContent = "Select & Copy";
        if (statusEl) {
          statusEl.textContent = "Clipboard access unavailable. Select the snippet above to copy.";
        }
      }

      resetTimer = setTimeout(() => {
        copyBtn.textContent = "Copy Snippet";
        resetTimer = null;
      }, RESET_FEEDBACK_DELAY_MS);
    });
  }

  if (openWidgetCta) {
    openWidgetCta.addEventListener("click", () => {
      const launcher = document.getElementById("sg-widget-launcher");
      if (launcher && launcher.getAttribute("aria-expanded") !== "true") {
        launcher.click();
      } else {
        const input = document.getElementById("sg-widget-input");
        if (input && !input.disabled) {
          input.focus();
        }
      }
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initWidgetDemoPage, { once: true });
} else {
  initWidgetDemoPage();
}
