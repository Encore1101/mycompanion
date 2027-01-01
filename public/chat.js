/**
 * Kuroha's private external conversation page.
 *
 * The page keeps the visible transcript in memory. A rolling eight-message
 * context is shared temporarily through the Companion Durable Object so
 * webchat, Roblox events, and autonomous decisions stay in sync; it expires
 * after 30 minutes without activity. Kuroha's selected long-term memories
 * are stored separately.
 */
const unlockPanel = document.getElementById("unlock-panel");
const companionPanel = document.getElementById("companion-panel");
const unlockForm = document.getElementById("unlock-form");
const accessInput = document.getElementById("access-input");
const unlockButton = document.getElementById("unlock-button");
const unlockStatus = document.getElementById("unlock-status");
const chatHistory = document.getElementById("chat-history");
const emptyState = document.getElementById("empty-state");
const typingIndicator = document.getElementById("typing-indicator");
const messageForm = document.getElementById("message-form");
const messageInput = document.getElementById("message-input");
const sendButton = document.getElementById("send-button");
const thinkingStatus = document.getElementById("thinking-status");
const bridgeTestButton = document.getElementById("bridge-test-button");
const bridgeTestStatus = document.getElementById("bridge-test-status");
const gameAwarenessStatus = document.getElementById("game-awareness-status");

let accessPassphrase = "";
let conversationContext = [];
let isGameRunning = false;
const defaultMessagePlaceholder = messageInput.getAttribute("placeholder") || "Write a message...";
let isProcessing = false;
let isBridgeTestProcessing = false;
let isGameAwarenessRefreshing = false;
let gameAwarenessTimer = null;
let searchObservationTimer = null;
let isSearchObservationsRefreshing = false;
let autonomousSpeechTimer = null;
let isAutonomousSpeechProcessing = false;
let pendingManualSubmission = false;

function focusComposerOnDesktop() {
  // Avoid popping up the software keyboard when a phone unlocks or sends.
  // Desktop users still get the convenient keyboard focus.
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    messageInput.focus();
  }
}

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function setGameRunning(running) {
  const wasRunning = isGameRunning;
  isGameRunning = running === true;

  messageInput.disabled = !isGameRunning || isProcessing;
  sendButton.disabled = !isGameRunning || isProcessing;
  messageInput.placeholder = isGameRunning
    ? defaultMessagePlaceholder
    : "Start Roblox to chat with Kuroha.";

  if (!isGameRunning) {
    stopAutonomousSpeech();
    stopSearchObservationPolling();
  } else if (!wasRunning) {
    startSearchObservationPolling();
    scheduleAutonomousSpeech(18000);
  }
}


function stopGameAwarenessPolling() {
  if (gameAwarenessTimer !== null) {
    window.clearInterval(gameAwarenessTimer);
    gameAwarenessTimer = null;
  }
}

function stopSearchObservationPolling() {
  if (searchObservationTimer !== null) {
    window.clearInterval(searchObservationTimer);
    searchObservationTimer = null;
  }
}

async function refreshSearchObservations() {
  if (!accessPassphrase || companionPanel.hidden || !isGameRunning || isSearchObservationsRefreshing) {
    return;
  }

  isSearchObservationsRefreshing = true;
  try {
    const response = await fetch("/api/companion/search-observations", {
      method: "GET",
      headers: { Authorization: `Bearer ${accessPassphrase}` },
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      stopGameAwarenessPolling();
      stopSearchObservationPolling();
      stopAutonomousSpeech();
      accessPassphrase = "";
      conversationContext = [];
      setGameRunning(false);
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
    }

    if (result.gameRunning === false) {
      setGameRunning(false);
      gameAwarenessStatus.textContent = "Game: not running — start Roblox to chat with Kuroha.";
      return;
    }

    if (!response.ok || !Array.isArray(result.observations)) {
      return;
    }

    for (const observation of result.observations) {
      if (typeof observation?.message !== "string" || !observation.message.trim()) {
        continue;
      }

      const message = observation.message.trim();
      conversationContext = [
        ...conversationContext,
        { role: "assistant", content: message },
      ].slice(-8);
      appendMessage("assistant", message);
    }
  } catch (error) {
    console.warn("Could not retrieve Kuroha's search observations:", error);
  } finally {
    isSearchObservationsRefreshing = false;
  }
}

function startSearchObservationPolling() {
  stopSearchObservationPolling();
  refreshSearchObservations();
  searchObservationTimer = window.setInterval(refreshSearchObservations, 900);
}

function stopAutonomousSpeech() {
  if (autonomousSpeechTimer !== null) {
    window.clearTimeout(autonomousSpeechTimer);
    autonomousSpeechTimer = null;
  }
}

function scheduleAutonomousSpeech(delayMs = 18000 + Math.random() * 7000) {
  stopAutonomousSpeech();

  if (!accessPassphrase || companionPanel.hidden || !isGameRunning || document.visibilityState !== "visible") {
    return;
  }

  autonomousSpeechTimer = window.setTimeout(requestAutonomousSpeech, delayMs);
}

async function requestAutonomousSpeech() {
  autonomousSpeechTimer = null;

  if (!accessPassphrase || companionPanel.hidden || !isGameRunning || document.visibilityState !== "visible") {
    return;
  }

  // Let the player finish typing or sending a message before Kuroha takes
  // the conversational turn herself.
  if (isProcessing || isAutonomousSpeechProcessing || messageInput.value.trim()) {
    scheduleAutonomousSpeech(10000);
    return;
  }

  isAutonomousSpeechProcessing = true;

  try {
    const response = await fetch("/api/companion/initiative", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessPassphrase}`,
      },
      body: JSON.stringify({
        messages: conversationContext.slice(-8),
      }),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      stopGameAwarenessPolling();
      stopSearchObservationPolling();
      stopAutonomousSpeech();
      accessPassphrase = "";
      conversationContext = [];
      setGameRunning(false);
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
    }

    if (result.gameRunning === false) {
      setGameRunning(false);
      gameAwarenessStatus.textContent = "Game: not running — start Roblox to chat with Kuroha.";
      return;
    }

    if (!response.ok) {
      throw new Error(
        typeof result.error === "string"
          ? result.error
          : "Kuroha couldn't start a conversation just now.",
      );
    }

    if (result.spoke === true && typeof result.reply === "string" && result.reply.trim()) {
      const reply = result.reply.trim();
      const lastMessage = conversationContext[conversationContext.length - 1];

      // The Worker already filters exact repeats. Keep a second small guard
      // here so the page never displays the same consecutive Kuroha message.
      if (!(lastMessage?.role === "assistant"
        && lastMessage.content.trim().toLowerCase() === reply.toLowerCase())) {
        conversationContext = [
          ...conversationContext,
          { role: "assistant", content: reply },
        ].slice(-8);

        appendMessage("assistant", reply);
      }
    }
  } catch (error) {
    // Autonomous checks are deliberately quiet when the service is unavailable.
    console.warn("Kuroha's autonomous conversation check failed:", error);
  } finally {
    isAutonomousSpeechProcessing = false;

    if (pendingManualSubmission) {
      pendingManualSubmission = false;
      if (accessPassphrase && !companionPanel.hidden && isGameRunning && messageInput.value.trim()) {
        // Preserve the player's message and send it with Kuroha's latest turn
        // already incorporated into the short conversation context.
        messageForm.requestSubmit();
        return;
      }
    }

    scheduleAutonomousSpeech();
  }
}

function startAutonomousSpeech() {
  stopAutonomousSpeech();
  // Give the player a little time to settle into the page before Kuroha
  // considers starting a conversation herself.
  scheduleAutonomousSpeech(18000);
}

function describeGameAwareness(state) {
  if (!state?.available) {
    return "Game: waiting for a fresh Roblox update...";
  }

  const location = state.location ? ` · ${state.location}` : "";
  let playerState = "game connected";

  if (state.searching && state.anxietyLevel === "very worried") {
    playerState = "she's searching for you, very worried";
  } else if (state.searching && state.anxietyLevel === "worried") {
    playerState = "she's searching for you, worried";
  } else if (state.searching) {
    playerState = "she's looking around";
  } else if (state.playerState === "visible") {
    playerState = "she can see you";
  } else if (state.playerState === "not-visible" && state.absenceMood === "independent") {
    playerState = "she's comfortable doing her own thing";
  } else if (state.playerState === "not-visible" && state.absenceMood === "curious") {
    playerState = "she's curious but relaxed";
  } else if (state.anxietyLevel === "very worried") {
    playerState = "she's getting very worried";
  } else if (state.anxietyLevel === "worried") {
    playerState = "she's getting worried";
  } else if (state.playerState === "not-visible") {
    playerState = "she can't see you right now";
  }

  return `Live · ${playerState}${location}`;
}

async function refreshGameAwareness() {
  if (!accessPassphrase || companionPanel.hidden || isGameAwarenessRefreshing) {
    return;
  }

  isGameAwarenessRefreshing = true;

  try {
    const response = await fetch("/api/game-awareness", {
      method: "GET",
      headers: { Authorization: `Bearer ${accessPassphrase}` },
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      stopGameAwarenessPolling();
      stopSearchObservationPolling();
      stopAutonomousSpeech();
      accessPassphrase = "";
      conversationContext = [];
      setGameRunning(false);
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
    }

    if (!response.ok) {
      throw new Error("Game awareness refresh failed.");
    }

    setGameRunning(result.available === true);
    gameAwarenessStatus.textContent = isGameRunning
      ? describeGameAwareness(result)
      : "Game: not running — start Roblox to chat with Kuroha.";
  } catch {
    setGameRunning(false);
    gameAwarenessStatus.textContent = "Game: connection unavailable — chat is paused.";
  } finally {
    isGameAwarenessRefreshing = false;
  }
}

function startGameAwarenessPolling() {
  stopGameAwarenessPolling();
  refreshGameAwareness();
  gameAwarenessTimer = window.setInterval(refreshGameAwareness, 5000);
}


async function sendBridgeTest() {
  if (!accessPassphrase || isBridgeTestProcessing) return;

  isBridgeTestProcessing = true;
  bridgeTestButton.disabled = true;
  setStatus(bridgeTestStatus, "Sending a test signal...");

  try {
    const response = await fetch("/api/bridge/test", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessPassphrase}` },
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      throw new Error("Your session expired. Please unlock the page again.");
    }
    if (!response.ok) {
      throw new Error(
        typeof result.error === "string"
          ? result.error
          : "Could not send the test signal.",
      );
    }
    if (result.ok !== true || result.queued !== true) {
      throw new Error("The mailbox did not confirm the test signal.");
    }

    setStatus(bridgeTestStatus, "Signal sent. Check Roblox Studio Output.");
  } catch (error) {
    setStatus(
      bridgeTestStatus,
      error instanceof Error ? error.message : "The test signal failed.",
      true,
    );
  } finally {
    isBridgeTestProcessing = false;
    bridgeTestButton.disabled = false;
  }
}

async function restoreConversationContext() {
  if (!accessPassphrase) return;

  try {
    const response = await fetch("/api/companion/context", {
      method: "GET",
      headers: { Authorization: `Bearer ${accessPassphrase}` },
      cache: "no-store",
    });
    if (!response.ok) return;

    const result = await response.json().catch(() => ({}));
    if (!Array.isArray(result.messages)) return;

    conversationContext = result.messages
      .filter((message) =>
        (message?.role === "user" || message?.role === "assistant")
        && typeof message.content === "string"
        && message.content.trim(),
      )
      .slice(-8)
      .map((message) => ({ role: message.role, content: message.content.trim() }));

    for (const row of chatHistory.querySelectorAll(".message-row")) {
      row.remove();
    }
    if (conversationContext.length === 0) {
      if (emptyState && !emptyState.isConnected) chatHistory.prepend(emptyState);
      return;
    }

    for (const message of conversationContext) {
      appendMessage(message.role, message.content);
    }
  } catch (error) {
    console.warn("Could not restore Kuroha's recent conversation:", error);
  }
}

async function unlock(event) {
  event.preventDefault();
  if (unlockButton.disabled) return;

  const candidate = accessInput.value;
  if (!candidate) return;

  unlockButton.disabled = true;
  setStatus(unlockStatus, "Checking access...");

  try {
    const response = await fetch("/api/session", {
      method: "GET",
      headers: { Authorization: `Bearer ${candidate}` },
      cache: "no-store",
    });

    if (response.status === 401) {
      throw new Error("That passphrase wasn't accepted. Check it and try again.");
    }
    if (!response.ok) {
      throw new Error("Kuroha's connection is unavailable right now.");
    }

    accessPassphrase = candidate;
    accessInput.value = "";
    unlockPanel.hidden = true;
    companionPanel.hidden = false;
    setGameRunning(false);
    gameAwarenessStatus.textContent = "Game: waiting for Roblox...";
    await restoreConversationContext();
    startGameAwarenessPolling();
    startAutonomousSpeech();
    focusComposerOnDesktop();
  } catch (error) {
    setStatus(
      unlockStatus,
      error instanceof Error ? error.message : "Could not unlock the page.",
      true,
    );
  } finally {
    unlockButton.disabled = false;
  }
}

function appendMessage(role, content) {
  if (emptyState?.isConnected) {
    emptyState.remove();
  }

  const row = document.createElement("article");
  row.className = `message-row ${role}`;

  const name = document.createElement("div");
  name.className = "message-name";
  name.textContent = role === "user" ? "You" : "Kuroha";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.textContent = content;

  row.append(name, bubble);
  chatHistory.appendChild(row);
  scrollHistoryToBottom();

  return row;
}

function scrollHistoryToBottom() {
  chatHistory.scrollTop = chatHistory.scrollHeight;
}

function setThinking(isThinking) {
  typingIndicator.hidden = !isThinking;
  if (isThinking) {
    scrollHistoryToBottom();
  }
}

async function sendMessage(event) {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text || isProcessing || !accessPassphrase || !isGameRunning) return;

  if (isAutonomousSpeechProcessing) {
    // Do not silently drop a manual message just because Kuroha is finishing
    // an autonomous turn. Keep the text in the composer and send it next.
    pendingManualSubmission = true;
    stopAutonomousSpeech();
    setStatus(thinkingStatus, "One moment — Kuroha is finishing her thought.");
    return;
  }

  isProcessing = true;
  sendButton.disabled = true;
  messageInput.disabled = true;
  messageInput.value = "";
  messageInput.style.height = "auto";
  setStatus(thinkingStatus, "");
  const userRow = appendMessage("user", text);
  setThinking(true);

  // The model receives only the last four exchanges, while the UI keeps
  // every message from this browser session available for scrolling.
  const messages = [
    ...conversationContext.slice(-8),
    { role: "user", content: text },
  ];

  try {
    const response = await fetch("/api/companion", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessPassphrase}`,
      },
      body: JSON.stringify({ messages }),
      cache: "no-store",
    });

    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      stopGameAwarenessPolling();
      stopSearchObservationPolling();
      stopAutonomousSpeech();
      accessPassphrase = "";
      conversationContext = [];
      setGameRunning(false);
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
    }

    if (result.gameRunning === false) {
      setGameRunning(false);
      gameAwarenessStatus.textContent = "Game: not running — start Roblox to chat with Kuroha.";
    }

    if (!response.ok) {
      throw new Error(
        typeof result.error === "string"
          ? result.error
          : "Kuroha couldn't answer just now. Please try again.",
      );
    }

    if (typeof result.reply !== "string" || !result.reply.trim()) {
      throw new Error("Kuroha returned an empty reply. Please try again.");
    }

    const reply = result.reply.trim();
    conversationContext = [
      ...messages,
      { role: "assistant", content: reply },
    ].slice(-8);

    appendMessage("assistant", reply);
    setStatus(thinkingStatus, "");
  } catch (error) {
    userRow.classList.add("failed");
    const note = document.createElement("div");
    note.className = "message-note";
    note.textContent = "Not delivered. Your text is back in the input so you can retry.";
    userRow.appendChild(note);

    setStatus(
      thinkingStatus,
      error instanceof Error ? error.message : "Something went wrong.",
      true,
    );
    messageInput.value = text;
  } finally {
    setThinking(false);
    isProcessing = false;
    sendButton.disabled = !isGameRunning;
    messageInput.disabled = !isGameRunning;
    focusComposerOnDesktop();
    scrollHistoryToBottom();
    scheduleAutonomousSpeech(18000 + Math.random() * 7000);
  }
}

unlockForm.addEventListener("submit", unlock);
messageForm.addEventListener("submit", sendMessage);
bridgeTestButton.addEventListener("click", sendBridgeTest);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshGameAwareness();
    if (accessPassphrase && !companionPanel.hidden) {
      refreshSearchObservations();
      scheduleAutonomousSpeech(12000);
    }
  } else {
    stopAutonomousSpeech();
  }
});

messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    messageForm.requestSubmit();
  }
});

messageInput.addEventListener("input", () => {
  messageInput.style.height = "auto";
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
});
