/**
 * Kuroha's private external conversation page.
 *
 * The visible conversation and short model context live only in page memory.
 * Nothing is written to localStorage, sessionStorage, cookies, or a database.
 * The UI shows the full current-session transcript; the model receives only
 * the most recent four exchanges to keep requests bounded.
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
const shareScreenButton = document.getElementById("share-screen-button");
const captureFrameButton = document.getElementById("capture-frame-button");
const stopScreenShareButton = document.getElementById("stop-screen-share-button");
const screenPreview = document.getElementById("screen-preview");
const visionStatus = document.getElementById("vision-status");

let accessPassphrase = "";
let conversationContext = [];
let isProcessing = false;
let isBridgeTestProcessing = false;
let isCapturingFrame = false;
let screenStream = null;

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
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

async function startScreenShare() {
  if (!accessPassphrase || screenStream) return;

  if (!navigator.mediaDevices?.getDisplayMedia) {
    setStatus(visionStatus, "This browser does not support screen sharing. Please use desktop Chrome or Edge.", true);
    return;
  }

  shareScreenButton.disabled = true;
  setStatus(visionStatus, "Choose the Roblox window in the browser's sharing dialog...");

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 12, max: 20 } },
      audio: false,
    });

    screenStream = stream;
    screenPreview.srcObject = stream;
    screenPreview.hidden = false;
    await screenPreview.play();

    shareScreenButton.hidden = true;
    captureFrameButton.disabled = false;
    stopScreenShareButton.hidden = false;
    setStatus(visionStatus, "Roblox window connected. Take a picture whenever you want Kuroha to look.");
    
    const [track] = stream.getVideoTracks();
    track?.addEventListener("ended", stopScreenShare, { once: true });
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      setStatus(visionStatus, "Screen sharing was cancelled or not allowed.", true);
    } else {
      setStatus(
        visionStatus,
        error instanceof Error ? error.message : "Could not share the Roblox window.",
        true,
      );
    }
    shareScreenButton.disabled = false;
  }
}

function stopScreenShare() {
  const stream = screenStream;
  screenStream = null;
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  screenPreview.pause();
  screenPreview.srcObject = null;
  screenPreview.hidden = true;
  shareScreenButton.hidden = false;
  shareScreenButton.disabled = false;
  captureFrameButton.disabled = true;
  stopScreenShareButton.hidden = true;

  if (!isCapturingFrame) {
    setStatus(visionStatus, "Screen sharing stopped. Share the Roblox window again to send another picture.");
  }
}

function appendImageObservation(imageUrl, caption, capturedAt) {
  if (emptyState?.isConnected) {
    emptyState.remove();
  }

  const row = document.createElement("article");
  row.className = "message-row vision-row";

  const name = document.createElement("div");
  name.className = "message-name";
  name.textContent = "Image received by Kuroha";

  const card = document.createElement("div");
  card.className = "vision-image-card";

  const image = document.createElement("img");
  image.src = imageUrl;
  image.alt = "Roblox window image sent to Kuroha";
  image.loading = "lazy";
  image.decoding = "async";

  const description = document.createElement("div");
  description.className = "vision-image-caption";
  description.textContent = caption;

  const time = document.createElement("time");
  time.className = "vision-image-time";
  time.dateTime = new Date(capturedAt).toISOString();
  time.textContent = `Captured ${new Date(capturedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;

  description.appendChild(time);
  card.append(image, description);
  row.append(name, card);
  chatHistory.appendChild(row);
  scrollHistoryToBottom();
}

async function captureFrameForKuroha() {
  if (!screenStream || isCapturingFrame || !accessPassphrase) return;

  if (!screenPreview.videoWidth || !screenPreview.videoHeight) {
    setStatus(visionStatus, "The shared window is not ready yet. Try again in a moment.", true);
    return;
  }

  isCapturingFrame = true;
  captureFrameButton.disabled = true;
  setStatus(visionStatus, "Sending the picture to Kuroha for analysis...");

  try {
    const sourceWidth = screenPreview.videoWidth;
    const sourceHeight = screenPreview.videoHeight;
    // Keep more detail in small characters, clothing and accessories.
    const maxWidth = 1600;
    const scale = Math.min(1, maxWidth / sourceWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));

    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      throw new Error("Could not prepare the screenshot.");
    }
    context.drawImage(screenPreview, 0, 0, canvas.width, canvas.height);

    const image = canvas.toDataURL("image/jpeg", 0.84);
    const capturedAt = Date.now();

    const response = await fetch("/api/vision/frame", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessPassphrase}`,
      },
      body: JSON.stringify({ image, capturedAt }),
      cache: "no-store",
    });
    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      accessPassphrase = "";
      conversationContext = [];
      stopScreenShare();
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
    }
    if (!response.ok || result.ok !== true || typeof result.caption !== "string") {
      const debug = result.debug && typeof result.debug === "object"
        ? result.debug
        : null;
      const debugFields = debug && Array.isArray(debug.outputKeys)
        ? debug.outputKeys.join(", ")
        : "";
      const fieldTypes = debug && debug.fieldTypes && typeof debug.fieldTypes === "object"
        ? Object.entries(debug.fieldTypes).map(([key, value]) => `${key}=${value}`).join(", ")
        : "";
      const outputType = debug && typeof debug.outputType === "string"
        ? debug.outputType
        : "";
      const finishReason = debug && typeof debug.finishReason === "string"
        ? debug.finishReason
        : "";
      const outputTokens = debug && typeof debug.outputTokens === "number"
        ? String(debug.outputTokens)
        : "";
      const diagnostics = [
        outputType ? `type: ${outputType}` : "",
        debugFields ? `fields: ${debugFields}` : "",
        fieldTypes ? `field types: ${fieldTypes}` : "",
        finishReason ? `finish: ${finishReason}` : "",
        outputTokens ? `output tokens: ${outputTokens}` : "",
      ].filter(Boolean);
      const diagnostic = diagnostics.length > 0
        ? ` (Model output — ${diagnostics.join("; ")})`
        : "";
      throw new Error(
        (typeof result.error === "string"
          ? result.error
          : "Kuroha could not receive this picture.") + diagnostic,
      );
    }

    appendImageObservation(image, result.caption, capturedAt);
    setStatus(visionStatus, "Kuroha received the picture and has updated her visual understanding.");
  } catch (error) {
    setStatus(
      visionStatus,
      error instanceof Error ? error.message : "Could not send this picture to Kuroha.",
      true,
    );
  } finally {
    isCapturingFrame = false;
    captureFrameButton.disabled = !screenStream;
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
    messageInput.focus();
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
  if (!text || isProcessing || !accessPassphrase) return;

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
      accessPassphrase = "";
      conversationContext = [];
      companionPanel.hidden = true;
      unlockPanel.hidden = false;
      setStatus(unlockStatus, "Your session expired. Please unlock again.", true);
      return;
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
    sendButton.disabled = false;
    messageInput.disabled = false;
    messageInput.focus();
    scrollHistoryToBottom();
  }
}

unlockForm.addEventListener("submit", unlock);
messageForm.addEventListener("submit", sendMessage);
bridgeTestButton.addEventListener("click", sendBridgeTest);
shareScreenButton.addEventListener("click", startScreenShare);
captureFrameButton.addEventListener("click", captureFrameForKuroha);
stopScreenShareButton.addEventListener("click", stopScreenShare);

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
