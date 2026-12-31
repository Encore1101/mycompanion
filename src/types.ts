/**
 * Type definitions for the companion AI Worker.
 */

export interface Env {
	/** Workers AI binding. */
	AI: Ai;

	/** Static assets used by the template chat page. */
	ASSETS: { fetch: (request: Request) => Promise<Response> };

	/** Persistent mailbox used to pass small, validated signals to Roblox. */
	COMPANION_BRIDGE: DurableObjectNamespace;

	/** Shared secret used by the Roblox server when calling this Worker. */
	ROBLOX_API_KEY?: string;

	/** Separate passphrase for the private browser-based Kuroha interface. */
	KUROHA_CHAT_PASSWORD?: string;
}

export interface ChatMessage {
	role: "system" | "user" | "assistant";
	content: string;
}

export interface CompanionMessage {
	role: "user" | "assistant";
	content: string;
}
