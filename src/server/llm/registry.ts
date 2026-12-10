// Provider → adapter. Adding a provider means adding its adapter file and one line here;
// nothing else in the app changes (PRD req. 64).

import { createAnthropicAdapter } from "./adapters/anthropic";
import { createGeminiAdapter } from "./adapters/gemini";
import { createOpenAiCompatibleAdapter } from "./adapters/openai-compatible";
import type { LlmAdapters } from "./types";

export const adapters: LlmAdapters = {
  ANTHROPIC: createAnthropicAdapter(),
  OPENAI: createOpenAiCompatibleAdapter("OPENAI"),
  AZURE_OPENAI: createOpenAiCompatibleAdapter("AZURE_OPENAI"),
  OLLAMA: createOpenAiCompatibleAdapter("OLLAMA"),
  OPENAI_COMPATIBLE: createOpenAiCompatibleAdapter("OPENAI_COMPATIBLE"),
  GEMINI: createGeminiAdapter(),
};
