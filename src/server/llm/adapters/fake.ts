// A scripted adapter for tests: no network, no provider. Each call takes the next
// scripted reply; every request is recorded so tests can inspect what was sent.

import type { LlmError } from "../errors";
import type { AdapterRequest, AdapterResult, LlmAdapter, LlmConnectionConfig } from "../types";

export type FakeReply =
  /** Returned as the model's text. Use JSON.stringify(...) for a valid answer. */
  | string
  /** Thrown, as a provider adapter would. */
  | LlmError
  /** Computed from the request. */
  | ((request: AdapterRequest) => string | Promise<string>);

export type FakeAdapter = LlmAdapter & {
  calls: { config: LlmConnectionConfig; request: AdapterRequest }[];
};

export function createFakeAdapter(replies: FakeReply[], model = "fake-model"): FakeAdapter {
  const queue = [...replies];
  const calls: FakeAdapter["calls"] = [];
  return {
    calls,
    async generate(config, request): Promise<AdapterResult> {
      calls.push({ config, request });
      const reply = queue.shift();
      if (reply === undefined) throw new Error("FakeAdapter: no scripted reply left");
      if (typeof reply === "function") return { text: await reply(request), model };
      if (typeof reply !== "string") throw reply;
      return {
        text: reply,
        model,
        usage: { inputTokens: request.prompt.length, outputTokens: reply.length },
      };
    },
  };
}
