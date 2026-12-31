/**
 * Kuroha's private external conversation page.
 * The passphrase and short context stay in volatile page memory only.
 * No transcript is rendered or saved to browser storage.
 */
const unlockPanel = document.getElementById("unlock-panel");
const companionPanel = document.getElementById("companion-panel");
const unlockForm = document.getElementById("unlock-form");
const accessInput = document.getElementById("access-input");
const unlockButton = document.getElementById("unlock-button");
const unlockStatus = document.getElementById("unlock-status");
const messageForm = document.getElementById("message-form");
const messageInput = document.getElementById("message-input");
const sendButton = document.getElementById("send-button");
const replyBubble = document.getElementById("reply-bubble");
const thinkingStatus = document.getElementById("thinking-status");

let accessPassphrase = "";
let conversationContext = [];
let isProcessing = false;

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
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
    setStatus(unlockStatus, error instanceof Error ? error.message : "Could not unlock the page.", true);
  } finally {
    unlockButton.disabled = false;
  }
}

function showLatestReply(text) {
  replyBubble.textContent = text;
  replyBubble.classList.remove("placeholder");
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
  setStatus(thinkingStatus, "Kuroha is thinking...");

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
      throw new Error(typeof result.error === "string" ? result.error : "Kuroha couldn't answer just now. Please try again.");
    }
    if (typeof result.reply !== "string" || !result.reply.trim()) {
      throw new Error("Kuroha returned an empty reply. Please try again.");
    }

    const reply = result.reply.trim();
    conversationContext = [...messages, { role: "assistant", content: reply }].slice(-8);
    showLatestReply(reply);
    setStatus(thinkingStatus, "");
  } catch (error) {
    setStatus(thinkingStatus, error instanceof Error ? error.message : "Something went wrong.", true);
    messageInput.value = text;
  } finally {
    isProcessing = false;
    sendButton.disabled = false;
    messageInput.disabled = false;
    messageInput.focus();
  }
}

unlockForm.addEventListener("submit", unlock);
messageForm.addEventListener("submit", sendMessage);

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
