/**
 * Type definitions for the companion AI Worker.
 */

export interface Env {
	/** Workers AI binding. */
	AI: Ai;

	/** Static assets used by the template chat page. */
	ASSETS: { fetch: (request: Request) => Promise<Response> };

	/** Shared secret used only by the Roblox server when calling this Worker. */
	ROBLOX_API_KEY?: string;
}

export interface ChatMessage {
	role: "system" | "user" | "assistant";
	content: string;
}

export interface CompanionMessage {
	role: "user" | "assistant";
	content: string;
}
