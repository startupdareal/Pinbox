import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOpenAiCompatibleAdapter } from "./adapters/openai-compatible";
import {
  assertAllowedUrl,
  BlockedAddressError,
  createGuardedFetch,
  isBlockedAddressError,
  isBlockedIp,
  publicOnlyLookup,
  type Resolver,
} from "./url-guard";

describe("isBlockedIp", () => {
  it.each([
    "127.0.0.1",
    "127.255.255.254",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.169.254", // cloud metadata
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "198.18.0.1",
    "::1",
    "::",
    "fe80::1",
    "fe80::1%eth0",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:7f00:1", // the same, in hex
    "::ffff:169.254.169.254",
    "64:ff9b::a9fe:a9fe", // NAT64 to 169.254.169.254
    "2001:db8::1",
    "not-an-ip",
  ])("blocks %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1", // just past 172.16/12
    "100.128.0.1", // just past 100.64/10
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
  ])("allows public %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(false);
  });
});

describe("assertAllowedUrl", () => {
  const resolveTo =
    (...addresses: string[]): Resolver =>
    async () =>
      addresses.map((address) => ({ address }));

  it("accepts a public host", async () => {
    const url = await assertAllowedUrl("https://llm.example.com/v1", {
      allowPrivate: false,
      resolve: resolveTo("93.184.216.34"),
    });
    expect(url.hostname).toBe("llm.example.com");
  });

  it.each([
    ["a private literal", "http://192.168.0.10:11434", resolveTo()],
    ["a bracketed IPv6 loopback", "http://[::1]:8080/v1", resolveTo()],
    ["the metadata service", "http://169.254.169.254/latest/meta-data", resolveTo()],
    ["a name that resolves privately", "http://ollama.internal:11434", resolveTo("10.1.2.3")],
    ["localhost", "http://localhost:11434", resolveTo("127.0.0.1", "::1")],
    [
      "a name with one private answer among public ones",
      "https://mixed.example.com",
      resolveTo("93.184.216.34", "10.0.0.1"),
    ],
  ])("blocks %s", async (_, url, resolve) => {
    await expect(assertAllowedUrl(url, { allowPrivate: false, resolve })).rejects.toMatchObject({
      reason: "PRIVATE_ADDRESS",
    });
  });

  it.each([
    ["ftp://llm.example.com"],
    ["file:///etc/passwd"],
    ["https://user:pass@llm.example.com"],
    ["not a url"],
  ])("rejects the form of %s", async (url) => {
    await expect(
      assertAllowedUrl(url, { allowPrivate: true, resolve: resolveTo("93.184.216.34") }),
    ).rejects.toMatchObject({ reason: "INVALID_URL" });
  });

  it("reports a name that doesn't resolve", async () => {
    const failing: Resolver = async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    };
    await expect(
      assertAllowedUrl("https://nope.invalid", { allowPrivate: false, resolve: failing }),
    ).rejects.toMatchObject({ reason: "UNRESOLVABLE" });
  });

  it("allows private hosts with LLM_ALLOW_PRIVATE_HOSTS, without resolving", async () => {
    const resolve: Resolver = async () => {
      throw new Error("should not resolve");
    };
    const url = await assertAllowedUrl("http://localhost:11434", { allowPrivate: true, resolve });
    expect(url.port).toBe("11434");
  });
});

describe("connect-time check", () => {
  it("publicOnlyLookup refuses a name that resolves to loopback", async () => {
    const error = await new Promise<Error | null>((resolve) =>
      publicOnlyLookup("localhost", {}, (err) => resolve(err)),
    );
    expect(error).toBeInstanceOf(BlockedAddressError);
  });
});

describe("against a real local server", () => {
  let server: Server;
  let base: string;
  let hits = 0;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      hits++;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          model: "llama3.1",
          choices: [{ finish_reason: "stop", message: { content: '{"title":"ok"}' } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const request = () => ({
    prompt: "p",
    schemaName: "x",
    jsonSchema: {},
    maxOutputTokens: 10,
    temperature: 0,
    signal: AbortSignal.timeout(5000),
  });

  it("blocks Ollama on loopback by default, before any request reaches it", async () => {
    const before = hits;
    const adapter = createOpenAiCompatibleAdapter("OLLAMA", {
      fetch: createGuardedFetch(() => false),
    });
    const error = await adapter
      .generate({ provider: "OLLAMA", model: "llama3.1", baseUrl: base }, request())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "LlmError", kind: "UNREACHABLE" });
    expect((error as Error).message).toContain("not allowed (PRIVATE_ADDRESS)");
    expect(hits).toBe(before);
  });

  it("reaches it with LLM_ALLOW_PRIVATE_HOSTS=true", async () => {
    const adapter = createOpenAiCompatibleAdapter("OLLAMA", {
      fetch: createGuardedFetch(() => true),
    });
    const result = await adapter.generate(
      { provider: "OLLAMA", model: "llama3.1", baseUrl: base },
      request(),
    );
    expect(result.text).toBe('{"title":"ok"}');
  });

  it("refuses at connect time even when the first check is skipped (DNS rebinding)", async () => {
    // Simulates a name that looked public at check time but now resolves to loopback:
    // the connection's own lookup must still refuse it.
    const before = hits;
    const port = (server.address() as AddressInfo).port;
    const agent = new Agent({ connect: { lookup: publicOnlyLookup } });
    const error = await undiciFetch(`http://localhost:${port}/`, { dispatcher: agent }).catch(
      (e: unknown) => e,
    );
    expect(isBlockedAddressError(error)).toBe(true);
    expect(hits).toBe(before);
    await agent.close();
  });
});
