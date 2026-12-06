// Server-side only. Never import from a client component; never use NEXT_PUBLIC_* for these values.

// Source: https://developers.openai.com/api/docs/models (GPT-6 Luna: cost-sensitive, high-volume).
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

export const DEFAULT_SYSTEM_PROMPT =
  "あなたは親切で簡潔な AI アシスタントです。ユーザーが日本語で質問した場合は日本語で、英語の場合は英語で答えてください。わからないことは推測せず、わからないと伝えてください。";

export type ServerConfig = {
  openaiApiKey: string;
  ticketSealKey: string;
  openaiModel: string;
  systemPrompt: string;
  backendUrl: string;
  backendPublishableKey: string;
};

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optional(env: Env, name: string, fallback: string): string {
  const value = env[name];
  return value && value.trim() !== "" ? value : fallback;
}

export function loadConfig(env: Env = process.env): ServerConfig {
  if (typeof window !== "undefined") {
    throw new Error("lib/config must only be used on the server");
  }
  return {
    openaiApiKey: required(env, "OPENAI_API_KEY"),
    ticketSealKey: required(env, "TICKET_SEAL_KEY"),
    openaiModel: optional(env, "OPENAI_MODEL", DEFAULT_OPENAI_MODEL),
    systemPrompt: optional(env, "SYSTEM_PROMPT", DEFAULT_SYSTEM_PROMPT),
    backendUrl: required(env, "AMPLIFY_BACKEND_URL"),
    backendPublishableKey: required(env, "AMPLIFY_BACKEND_PUBLISHABLE_KEY"),
  };
}
