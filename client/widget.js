// ==========================================================================
// SupportGenius AI — Reusable CSP-Safe Floating Chat Widget
// Pure ES Module • Strict CSP Compliant • Same-Origin Session & Sanitized Markdown
// ==========================================================================

import {
  createChatState,
  beginRequest,
  resetSession as resetChatState,
  acceptsReply,
  completeRequest
} from "./chat-state.js";

const REQUEST_TIMEOUT_MS = 45000;
const SESSION_OP_TIMEOUT_MS = 15000;
const COLD_START_MAX_RETRIES = 3;
const COLD_START_RETRY_DELAY_MS = 2500;
const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

export const WIDGET_STARTER_QUESTIONS = Object.freeze([
  "What is your returns policy?",
  "How long does shipping take?",
  "What are your operating hours?"
]);

function generateId(prefix = "wreq_") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return prefix + crypto.randomUUID().replace(/-/g, "").substring(0, 24);
  }
  return prefix + Math.random().toString(36).substring(2, 11) + "_" + Date.now().toString(36);
}

/**
 * Validates the public /capabilities contract.
 * @param {any} cap
 * @returns {boolean}
 */
export function isValidWidgetCapabilities(cap) {
  if (!cap || typeof cap !== "object") return false;
  if (cap.mode !== "support" && cap.mode !== "demo") return false;
  if (cap.actionsEnabled !== false) return false;
  if (cap.sessionRequired !== true) return false;
  return true;
}

/**
 * Formats honest mode badge and disclosure text from /capabilities.
 * @param {"demo" | "support" | string | null} mode
 * @returns {{ badge: string, note: string, welcome: string }}
 */
export function describeWidgetMode(mode) {
  if (mode === "demo") {
    return {
      badge: "Demo",
      note: "Demonstration mode — simulated answers, no automated actions.",
      welcome: "Welcome to the SupportGenius AI demonstration. Ask a question about returns, shipping, or operating hours."
    };
  }
  if (mode === "support") {
    return {
      badge: "Support",
      note: "Document support — automated actions unavailable.",
      welcome: "Welcome to SupportGenius AI. Ask a question about our documented policies or services."
    };
  }
  return {
    badge: "Unavailable",
    note: "Configuration unavailable — automated actions unavailable.",
    welcome: "Support assistant is currently unavailable."
  };
}

/**
 * Renders assistant Markdown via vendored marked + DOMPurify with fail-closed literal-text fallback.
 * @param {string} text
 * @param {{ marked?: any, DOMPurify?: any }} [deps]
 * @returns {{ html: string | null, text: string }}
 */
export function renderSafeMarkdown(text, deps = {}) {
  const safeText = typeof text === "string" ? text : String(text ?? "");
  const markedImpl = deps.marked ?? (typeof window !== "undefined" ? window.marked : undefined);
  const purifyImpl = deps.DOMPurify ?? (typeof window !== "undefined" ? window.DOMPurify : undefined);

  if (
    markedImpl &&
    typeof markedImpl.parse === "function" &&
    purifyImpl &&
    typeof purifyImpl.sanitize === "function"
  ) {
    try {
      const rawMarkup = markedImpl.parse(safeText);
      const cleanMarkup = purifyImpl.sanitize(rawMarkup);
      if (typeof cleanMarkup === "string") {
        return { html: cleanMarkup, text: safeText };
      }
    } catch {
      return { html: null, text: safeText };
    }
  }
  return { html: null, text: safeText };
}

function ensureWidgetStylesheet() {
  if (typeof document === "undefined") return;
  const existing = document.querySelector('link[rel="stylesheet"][href*="/widget.css"]');
  if (existing) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/widget.css";
  document.head.appendChild(link);
}

/**
 * Mounts the floating SupportGenius AI chat widget into the document.
 * @param {{ container?: HTMLElement, fetchImpl?: typeof fetch }} [options]
 * @returns {{ destroy: () => void, open: () => void, close: () => void } | null}
 */
export function mountSupportWidget(options = {}) {
  if (typeof document === "undefined") return null;

  const existingRoot = document.getElementById("sg-widget-root");
  if (existingRoot) return null;

  ensureWidgetStylesheet();

  const container = options.container || document.body;
  const fetchFn = options.fetchImpl || window.fetch.bind(window);

  // Build DOM without inline event handlers or inline scripts (strict CSP)
  const root = document.createElement("div");
  root.id = "sg-widget-root";
  root.className = "sg-widget-root";

  const launcher = document.createElement("button");
  launcher.id = "sg-widget-launcher";
  launcher.type = "button";
  launcher.className = "sg-widget-launcher";
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "sg-widget-drawer");
  launcher.setAttribute("aria-label", "Open SupportGenius AI support chat");

  const launcherMark = document.createElement("img");
  launcherMark.src = "/assets/brand/supportgenius-mark.svg";
  launcherMark.width = 22;
  launcherMark.height = 22;
  launcherMark.alt = "";
  launcherMark.className = "sg-widget-launcher-mark";
  launcherMark.setAttribute("aria-hidden", "true");

  const launcherLabel = document.createElement("span");
  launcherLabel.textContent = "Support";

  launcher.appendChild(launcherMark);
  launcher.appendChild(launcherLabel);

  const drawer = document.createElement("section");
  drawer.id = "sg-widget-drawer";
  drawer.className = "sg-widget-drawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-modal", "false");
  drawer.setAttribute("aria-labelledby", "sg-widget-title");
  drawer.hidden = true;

  // Header
  const header = document.createElement("header");
  header.className = "sg-widget-header";

  const identity = document.createElement("div");
  identity.className = "sg-widget-identity";

  const brandMark = document.createElement("img");
  brandMark.src = "/assets/brand/supportgenius-mark.svg";
  brandMark.width = 26;
  brandMark.height = 26;
  brandMark.alt = "";
  brandMark.className = "sg-widget-brand-mark";
  brandMark.setAttribute("aria-hidden", "true");

  const titleGroup = document.createElement("div");
  titleGroup.className = "sg-widget-title-group";

  const titleRow = document.createElement("div");
  titleRow.className = "sg-widget-title-row";

  const title = document.createElement("h2");
  title.id = "sg-widget-title";
  title.className = "sg-widget-title";
  title.textContent = "SupportGenius AI";

  const modeBadge = document.createElement("span");
  modeBadge.id = "sg-widget-mode-badge";
  modeBadge.className = "sg-widget-mode-badge";
  modeBadge.textContent = "Checking";

  titleRow.appendChild(title);
  titleRow.appendChild(modeBadge);
  titleGroup.appendChild(titleRow);
  identity.appendChild(brandMark);
  identity.appendChild(titleGroup);

  const headerActions = document.createElement("div");
  headerActions.className = "sg-widget-header-actions";

  const resetBtn = document.createElement("button");
  resetBtn.id = "sg-widget-reset";
  resetBtn.type = "button";
  resetBtn.className = "sg-widget-icon-btn";
  resetBtn.setAttribute("aria-label", "Reset conversation");
  resetBtn.textContent = "Reset";
  resetBtn.disabled = true;

  const closeBtn = document.createElement("button");
  closeBtn.id = "sg-widget-close";
  closeBtn.type = "button";
  closeBtn.className = "sg-widget-icon-btn";
  closeBtn.setAttribute("aria-label", "Close support chat");
  closeBtn.textContent = "Close";

  headerActions.appendChild(resetBtn);
  headerActions.appendChild(closeBtn);
  header.appendChild(identity);
  header.appendChild(headerActions);

  // Mode disclosure bar
  const disclosure = document.createElement("div");
  disclosure.id = "sg-widget-mode-note";
  disclosure.className = "sg-widget-disclosure";
  disclosure.setAttribute("role", "note");
  disclosure.textContent = "Checking assistant configuration...";

  // Transcript
  const messagesEl = document.createElement("div");
  messagesEl.id = "sg-widget-messages";
  messagesEl.className = "sg-widget-messages";
  messagesEl.setAttribute("role", "log");
  messagesEl.setAttribute("aria-live", "polite");
  messagesEl.setAttribute("aria-label", "Support conversation transcript");

  // Starter FAQ chips
  const startersEl = document.createElement("div");
  startersEl.id = "sg-widget-starters";
  startersEl.className = "sg-widget-starters";
  startersEl.setAttribute("role", "group");
  startersEl.setAttribute("aria-label", "Suggested support questions");

  const chipButtons = WIDGET_STARTER_QUESTIONS.map((question) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sg-widget-chip";
    chip.dataset.sgStarter = "true";
    chip.textContent = question;
    chip.disabled = true;
    startersEl.appendChild(chip);
    return chip;
  });

  // Composer form
  const form = document.createElement("form");
  form.id = "sg-widget-form";
  form.className = "sg-widget-form";
  form.setAttribute("action", "#");

  const inputLabel = document.createElement("label");
  inputLabel.htmlFor = "sg-widget-input";
  inputLabel.className = "sg-sr-only";
  inputLabel.textContent = "Ask a support question";

  const inputEl = document.createElement("textarea");
  inputEl.id = "sg-widget-input";
  inputEl.name = "message";
  inputEl.className = "sg-widget-input";
  inputEl.rows = 1;
  inputEl.maxLength = 2000;
  inputEl.placeholder = "Preparing conversation...";
  inputEl.setAttribute("autocomplete", "off");
  inputEl.setAttribute("aria-label", "Ask a support question");
  inputEl.disabled = true;

  const sendBtn = document.createElement("button");
  sendBtn.id = "sg-widget-send";
  sendBtn.type = "submit";
  sendBtn.className = "sg-widget-send";
  sendBtn.setAttribute("aria-label", "Send message");
  sendBtn.textContent = "Send";
  sendBtn.disabled = true;

  form.appendChild(inputLabel);
  form.appendChild(inputEl);
  form.appendChild(sendBtn);

  drawer.appendChild(header);
  drawer.appendChild(disclosure);
  drawer.appendChild(messagesEl);
  drawer.appendChild(startersEl);
  drawer.appendChild(form);

  root.appendChild(drawer);
  root.appendChild(launcher);
  container.appendChild(root);

  // State machine
  // "uninitialized" | "initializing" | "ready" | "chatPending" | "resetting" | "needsRecovery"
  let sessionStatus = "uninitialized";
  let isSessionOpInProgress = false;
  let activeOpId = 0;
  let chatState = createChatState();
  let capabilities = null;
  let activeAbortController = null;
  let isOpen = false;
  let isDestroyed = false;

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function applyModeUI(mode) {
    const info = describeWidgetMode(mode);
    modeBadge.textContent = info.badge;
    disclosure.textContent = info.note;
  }

  function updateControls() {
    const isReady = sessionStatus === "ready";
    const isPending = sessionStatus === "chatPending";
    const isResetting = sessionStatus === "resetting";
    const isInit = sessionStatus === "initializing" || sessionStatus === "uninitialized";
    const isRecovery = sessionStatus === "needsRecovery";

    inputEl.disabled = !isReady;
    sendBtn.disabled = !isReady;
    resetBtn.disabled = isPending || isResetting || isInit;

    if (isInit) {
      inputEl.placeholder = "Preparing conversation...";
    } else if (isResetting) {
      inputEl.placeholder = "Resetting conversation...";
    } else if (isRecovery) {
      inputEl.placeholder = "Session expired. Click Reset to recover.";
    } else {
      inputEl.placeholder = "Ask a support question...";
    }

    chipButtons.forEach((chip) => {
      chip.disabled = !isReady;
      chip.setAttribute("aria-disabled", String(!isReady));
    });
  }

  function appendMessage(text, isUser, optionsArg = {}) {
    const { isError = false, showRecoveryAction = false } = optionsArg;
    const msg = document.createElement("div");
    msg.className = `sg-widget-msg ${isUser ? "sg-widget-msg-user" : "sg-widget-msg-ai"}${isError ? " sg-widget-msg-error" : ""}`;

    const bubble = document.createElement("div");
    bubble.className = "sg-widget-bubble";

    if (isError) {
      const label = document.createElement("span");
      label.className = "sg-widget-error-label";
      label.textContent = "Error";
      bubble.appendChild(label);
    }

    if (isUser) {
      bubble.textContent = text;
    } else if (isError) {
      const p = document.createElement("p");
      p.textContent = text;
      bubble.appendChild(p);
    } else {
      const rendered = renderSafeMarkdown(text);
      if (rendered.html !== null) {
        bubble.innerHTML = rendered.html;
      } else {
        bubble.textContent = rendered.text;
      }
    }

    if (showRecoveryAction) {
      const recoverBtn = document.createElement("button");
      recoverBtn.type = "button";
      recoverBtn.className = "sg-widget-recovery-btn";
      recoverBtn.textContent = "Reset session";
      recoverBtn.addEventListener("click", () => {
        handleReset();
      });
      bubble.appendChild(recoverBtn);
    }

    msg.appendChild(bubble);
    messagesEl.appendChild(msg);
    scrollToBottom();
    return msg;
  }

  function appendLoading() {
    const msg = document.createElement("div");
    msg.className = "sg-widget-msg sg-widget-msg-ai";
    msg.dataset.sgLoading = "true";

    const bubble = document.createElement("div");
    bubble.className = "sg-widget-bubble sg-widget-loading";
    bubble.setAttribute("role", "status");
    bubble.setAttribute("aria-live", "polite");
    bubble.textContent = "Waiting for reply...";

    msg.appendChild(bubble);
    messagesEl.appendChild(msg);
    scrollToBottom();
    return msg;
  }

  function clearMessages() {
    while (messagesEl.firstChild) {
      messagesEl.removeChild(messagesEl.firstChild);
    }
  }

  function applySuccessfulRotation(mode, shouldFocusInput = true) {
    if (isDestroyed) return;
    if (!isValidWidgetCapabilities(capabilities)) {
      capabilities = null;
      sessionStatus = "needsRecovery";
      applyModeUI("unavailable");
      updateControls();
      appendMessage("Valid server capabilities required. Click Reset to retry.", false, {
        isError: true,
        showRecoveryAction: true
      });
      return;
    }

    isSessionOpInProgress = false;
    chatState = resetChatState(chatState);
    clearMessages();

    const modeInfo = describeWidgetMode(mode);
    applyModeUI(mode);
    appendMessage(modeInfo.welcome, false);

    inputEl.value = "";
    sessionStatus = "ready";
    updateControls();

    if (shouldFocusInput && isOpen) {
      inputEl.focus();
    }
  }

  async function bootstrapSession(shouldFocusInput = true) {
    if (isDestroyed || sessionStatus === "chatPending" || isSessionOpInProgress) return;

    const opId = ++activeOpId;
    isSessionOpInProgress = true;
    sessionStatus = "initializing";
    updateControls();

    let abortController = null;
    let timeoutId = null;

    try {
      for (let attempt = 0; attempt <= COLD_START_MAX_RETRIES; attempt += 1) {
        abortController = new AbortController();
        timeoutId = setTimeout(() => abortController.abort(), SESSION_OP_TIMEOUT_MS);

        try {
          const capRes = await fetchFn("/capabilities", {
            signal: abortController.signal,
            credentials: "same-origin"
          });
          if (TRANSIENT_GATEWAY_STATUSES.has(capRes.status) && attempt < COLD_START_MAX_RETRIES) {
            throw Object.assign(new Error("Assistant backend is waking up"), { isTransientColdStart: true });
          }
          if (!capRes.ok) {
            throw new Error("Failed to load assistant configuration.");
          }
          const capData = await capRes.json();
          if (!isValidWidgetCapabilities(capData)) {
            capabilities = null;
            throw new Error("Unsupported assistant configuration.");
          }

          if (opId !== activeOpId || isDestroyed) return;
          capabilities = capData;
          applyModeUI(capData.mode);

          const sessRes = await fetchFn("/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: abortController.signal,
            credentials: "same-origin"
          });
          if (TRANSIENT_GATEWAY_STATUSES.has(sessRes.status) && attempt < COLD_START_MAX_RETRIES) {
            throw Object.assign(new Error("Assistant backend is waking up"), { isTransientColdStart: true });
          }
          if (sessRes.status !== 204) {
            throw new Error(`Failed to initialize session (status: ${sessRes.status}).`);
          }

          if (opId !== activeOpId || isDestroyed) return;
          applySuccessfulRotation(capData.mode, shouldFocusInput);
          return;
        } catch (attemptErr) {
          clearTimeout(timeoutId);
          timeoutId = null;
          if (attemptErr?.isTransientColdStart && attempt < COLD_START_MAX_RETRIES && opId === activeOpId && !isDestroyed) {
            inputEl.placeholder = "Waking assistant...";
            await new Promise((resolve) => setTimeout(resolve, COLD_START_RETRY_DELAY_MS));
            if (opId !== activeOpId || isDestroyed) return;
            continue;
          }
          throw attemptErr;
        }
      }
    } catch (err) {
      capabilities = null;
      if (opId !== activeOpId || isDestroyed) return;
      sessionStatus = "needsRecovery";
      applyModeUI("unavailable");
      updateControls();
      clearMessages();
      const message = abortController?.signal?.aborted
        ? "Session initialization timed out. Please click Reset to retry."
        : (err?.message || "Failed to initialize conversation session.");
      appendMessage(message, false, { isError: true, showRecoveryAction: true });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      isSessionOpInProgress = false;
    }
  }

  async function handleReset() {
    if (isDestroyed || sessionStatus === "chatPending" || isSessionOpInProgress) return;

    if (!isValidWidgetCapabilities(capabilities) || sessionStatus === "needsRecovery") {
      capabilities = null;
      return bootstrapSession(true);
    }

    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const opId = ++activeOpId;
    isSessionOpInProgress = true;
    sessionStatus = "resetting";
    updateControls();

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), SESSION_OP_TIMEOUT_MS);

    try {
      const res = await fetchFn("/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortController.signal,
        credentials: "same-origin"
      });
      if (res.status !== 204) {
        throw new Error(`Failed to reset session (status: ${res.status}).`);
      }
      if (opId !== activeOpId || isDestroyed) return;
      applySuccessfulRotation(capabilities.mode, true);
    } catch (err) {
      capabilities = null;
      if (opId !== activeOpId || isDestroyed) return;
      sessionStatus = "needsRecovery";
      updateControls();
      appendMessage(
        abortController.signal.aborted
          ? "Session reset timed out. Please click Reset to retry."
          : (err?.message || "Could not reset session. Please click Reset to retry."),
        false,
        { isError: true, showRecoveryAction: true }
      );
    } finally {
      clearTimeout(timeoutId);
      isSessionOpInProgress = false;
    }
  }

  async function handleSend(textOverride = null) {
    if (isDestroyed || sessionStatus !== "ready") return;

    const text = (textOverride !== null ? textOverride : inputEl.value).trim();
    if (!text) return;

    const requestId = generateId("wreq_");
    const requestGeneration = chatState.generation;

    const nextState = beginRequest(chatState, requestId);
    if (nextState === chatState) return;
    chatState = nextState;

    sessionStatus = "chatPending";
    updateControls();

    appendMessage(text, true);
    inputEl.value = "";
    const loadingEl = appendLoading();

    const abortController = new AbortController();
    activeAbortController = abortController;
    const timeoutId = setTimeout(() => abortController.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetchFn("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ message: text }),
        signal: abortController.signal
      });

      if (!acceptsReply(chatState, { requestId, generation: requestGeneration })) {
        loadingEl.remove();
        return;
      }

      if (res.status === 401) {
        loadingEl.remove();
        sessionStatus = "needsRecovery";
        appendMessage("Session required or expired. Click Reset to start a fresh session.", false, {
          isError: true,
          showRecoveryAction: true
        });
        updateControls();
        return;
      }

      if (res.status === 409) {
        loadingEl.remove();
        appendMessage("A reply is already being processed. Please wait.", false, { isError: true });
        return;
      }

      if (res.status === 429) {
        loadingEl.remove();
        const retryHeader = res.headers.get("Retry-After");
        const retrySeconds = parseInt(retryHeader, 10);
        const waitText = !isNaN(retrySeconds) && retrySeconds > 0
          ? `Rate limit exceeded. Please wait ${retrySeconds} seconds before trying again.`
          : "Rate limit exceeded. Please wait a moment before trying again.";
        appendMessage(waitText, false, { isError: true });
        return;
      }

      if (res.status === 422) {
        let problem = {};
        try {
          problem = await res.json();
        } catch {
          // ignore malformed problem JSON
        }
        loadingEl.remove();
        if (!acceptsReply(chatState, { requestId, generation: requestGeneration })) return;
        const detail = problem.detail || problem.message || "Message validation failed.";
        appendMessage(detail, false, { isError: true });
        return;
      }

      if (!res.ok) {
        loadingEl.remove();
        if (!acceptsReply(chatState, { requestId, generation: requestGeneration })) return;
        appendMessage(
          "No reply received. Please try again. If the problem continues, contact support.",
          false,
          { isError: true }
        );
        return;
      }

      const data = await res.json();
      loadingEl.remove();

      if (acceptsReply(chatState, { requestId, generation: requestGeneration })) {
        appendMessage(data.reply ?? "", false);
      }
    } catch {
      loadingEl.remove();
      if (!acceptsReply(chatState, { requestId, generation: requestGeneration })) return;
      appendMessage(
        "No reply received. Please try again. If the problem continues, contact support.",
        false,
        { isError: true }
      );
    } finally {
      clearTimeout(timeoutId);
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      loadingEl.remove();

      if (acceptsReply(chatState, { requestId, generation: requestGeneration })) {
        chatState = completeRequest(chatState, { requestId, generation: requestGeneration });
        if (sessionStatus === "chatPending") {
          sessionStatus = "ready";
          updateControls();
          if (isOpen) {
            inputEl.focus();
          }
        }
      }
    }
  }

  function openDrawer() {
    if (isDestroyed || isOpen) return;
    isOpen = true;
    drawer.hidden = false;
    launcher.setAttribute("aria-expanded", "true");
    launcher.setAttribute("aria-label", "Close SupportGenius AI support chat");

    if (sessionStatus === "uninitialized") {
      bootstrapSession(true);
    } else if (sessionStatus === "ready") {
      inputEl.focus();
    } else {
      closeBtn.focus();
    }
  }

  function closeDrawer(returnFocus = true) {
    if (isDestroyed || !isOpen) return;
    isOpen = false;
    drawer.hidden = true;
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-label", "Open SupportGenius AI support chat");
    if (returnFocus) {
      launcher.focus();
    }
  }

  function onLauncherClick() {
    if (isOpen) {
      closeDrawer(true);
    } else {
      openDrawer();
    }
  }

  function onCloseClick() {
    closeDrawer(true);
  }

  function onResetClick() {
    handleReset();
  }

  function onFormSubmit(e) {
    e.preventDefault();
    if (sessionStatus !== "ready") return;
    handleSend();
  }

  function onInputKeydown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (sessionStatus === "ready") {
        handleSend();
      }
    }
  }

  function onDocumentKeydown(e) {
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      closeDrawer(true);
    }
  }

  launcher.addEventListener("click", onLauncherClick);
  closeBtn.addEventListener("click", onCloseClick);
  resetBtn.addEventListener("click", onResetClick);
  form.addEventListener("submit", onFormSubmit);
  inputEl.addEventListener("keydown", onInputKeydown);
  document.addEventListener("keydown", onDocumentKeydown);

  const chipListeners = chipButtons.map((chip) => {
    const handler = () => {
      if (sessionStatus !== "ready") return;
      const question = chip.textContent.trim();
      if (question) {
        handleSend(question);
      }
    };
    chip.addEventListener("click", handler);
    return { chip, handler };
  });

  updateControls();

  return {
    open: openDrawer,
    close: () => closeDrawer(false),
    destroy: () => {
      isDestroyed = true;
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      launcher.removeEventListener("click", onLauncherClick);
      closeBtn.removeEventListener("click", onCloseClick);
      resetBtn.removeEventListener("click", onResetClick);
      form.removeEventListener("submit", onFormSubmit);
      inputEl.removeEventListener("keydown", onInputKeydown);
      document.removeEventListener("keydown", onDocumentKeydown);
      chipListeners.forEach(({ chip, handler }) => chip.removeEventListener("click", handler));
      root.remove();
    }
  };
}

// Auto-mount on same-origin pages unless explicitly disabled
if (typeof document !== "undefined") {
  const autoMount = () => {
    if (document.body?.dataset?.sgWidgetAuto === "false") return;
    mountSupportWidget();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoMount, { once: true });
  } else {
    autoMount();
  }
}
