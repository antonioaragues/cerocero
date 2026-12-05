import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { amzDates, canonicalUri, signRequest } from "../src/adapters/llm/sigv4.ts";
import { createBedrockProvider } from "../src/adapters/llm/bedrock.ts";
import { createLlmClientFromVars } from "../src/adapters/llm/config.ts";

describe("SigV4 (Web Crypto)", () => {
  it("matches the official aws-sig-v4-test-suite «get-vanilla» case", async () => {
    // Credentials, date and expected signature from the suite (get-vanilla.authz)
    const headers = await signRequest({
      method: "GET",
      url: "https://example.amazonaws.com/",
      region: "us-east-1",
      service: "service",
      credentials: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" },
      now: new Date("2015-08-30T12:36:00Z"),
    });
    expect(headers.Authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31"
    );
    expect(headers["x-amz-date"]).toBe("20150830T123600Z");
  });

  it("encodes path segments twice, as AWS requires for every service but S3", () => {
    expect(canonicalUri("/model/anthropic.claude-v1%3A0/converse")).toBe("/model/anthropic.claude-v1%253A0/converse");
    expect(canonicalUri("/")).toBe("/");
  });

  it("signs the session token when there is one", async () => {
    const headers = await signRequest({
      method: "POST",
      url: "https://bedrock-runtime.eu-west-1.amazonaws.com/model/x/converse",
      headers: { "content-type": "application/json" },
      body: "{}",
      region: "eu-west-1",
      service: "bedrock",
      credentials: { accessKeyId: "AKID", secretAccessKey: "secret", sessionToken: "token" },
      now: new Date("2026-12-05T10:00:00Z"),
    });
    expect(headers["x-amz-security-token"]).toBe("token");
    expect(headers.Authorization).toContain("SignedHeaders=content-type;host;x-amz-date;x-amz-security-token");
    expect(amzDates(new Date("2026-12-05T10:00:00.123Z"))).toEqual({ amzDate: "20261205T100000Z", dateStamp: "20261205" });
  });
});

const request = {
  task: "extraction" as const,
  systemPrompt: "Eres un extractor.",
  userPrompt: "Texto",
  schemaName: "batch_clusters",
  jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
  zodSchema: z.object({ ok: z.boolean() }),
};

function stubFetch(...responses: Array<{ status?: number; body: unknown }>) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const queue = [...responses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      const next = queue.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
    })
  );
  return calls;
}

const converse = (content: unknown[], usage = { inputTokens: 120, outputTokens: 30 }) => ({
  body: { output: { message: { role: "assistant", content } }, usage, stopReason: "tool_use" },
});

afterEach(() => vi.unstubAllGlobals());

describe("Bedrock provider (Converse API)", () => {
  it("forces a tool with our schema and returns its input, with token usage", async () => {
    const calls = stubFetch(converse([{ toolUse: { toolUseId: "t1", name: "batch_clusters", input: { ok: true } } }]));
    const p = createBedrockProvider({ region: "eu-west-1", apiKey: "bedrock-api-key-0123456789" });
    const result = await p.generateJson(request, ["eu.anthropic.claude-haiku-4-5-v1:0"]);

    expect(result).toEqual({
      data: { ok: true },
      provider: "bedrock",
      modelUsed: "eu.anthropic.claude-haiku-4-5-v1:0",
      usage: { promptTokens: 120, completionTokens: 30 },
    });
    expect(calls[0]?.url).toBe(
      "https://bedrock-runtime.eu-west-1.amazonaws.com/model/eu.anthropic.claude-haiku-4-5-v1%3A0/converse"
    );
    expect(calls[0]?.headers.Authorization).toBe("Bearer bedrock-api-key-0123456789");
    expect(calls[0]?.body).toMatchObject({
      system: [{ text: "Eres un extractor." }],
      messages: [{ role: "user", content: [{ text: "Texto" }] }],
      inferenceConfig: { temperature: 0, maxTokens: 4096 },
      toolConfig: {
        tools: [{ toolSpec: { name: "batch_clusters", inputSchema: { json: request.jsonSchema } } }],
        toolChoice: { tool: { name: "batch_clusters" } },
      },
    });
  });

  it("signs with AWS credentials when there is no API key", async () => {
    const calls = stubFetch(converse([{ toolUse: { input: { ok: false } } }]));
    const p = createBedrockProvider({
      region: "us-east-1",
      credentials: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secreto" },
    });
    await p.generateJson(request, ["amazon.nova-pro-v1:0"]);
    expect(calls[0]?.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/us-east-1\/bedrock\/aws4_request/);
    expect(calls[0]?.headers["x-amz-date"]).toMatch(/^\d{8}T\d{6}Z$/);
  });

  it("in prompt mode sends no tool and parses JSON from the text answer", async () => {
    const calls = stubFetch(converse([{ text: '```json\n{"ok": true}\n```' }]));
    const p = createBedrockProvider({ region: "eu-west-1", apiKey: "bedrock-api-key-0123456789", jsonMode: "prompt" });
    expect((await p.generateJson(request, ["meta.llama3-70b"])).data).toEqual({ ok: true });
    expect(calls[0]?.body.toolConfig).toBeUndefined();
    expect(JSON.stringify(calls[0]?.body.system)).toContain("JSON Schema");
  });

  it("tries the next model when one fails", async () => {
    const calls = stubFetch({ status: 429, body: { message: "Too many requests" } }, converse([{ toolUse: { input: { ok: true } } }]));
    const p = createBedrockProvider({ region: "eu-west-1", apiKey: "bedrock-api-key-0123456789" });
    const result = await p.generateJson(request, ["modelo-a", "modelo-b"]);
    expect(calls).toHaveLength(2);
    expect(result.modelUsed).toBe("modelo-b");
  });

  it("needs a region and an API key or credentials", () => {
    expect(createBedrockProvider({ apiKey: "bedrock-api-key-0123456789" }).isConfigured()).toBe(false);
    expect(createBedrockProvider({ region: "eu-west-1" }).isConfigured()).toBe(false);
    expect(createBedrockProvider({ region: "eu-west-1", credentials: { accessKeyId: "a", secretAccessKey: "b" } }).isConfigured()).toBe(true);
  });

  it("is configured from variables like any other provider", () => {
    const client = createLlmClientFromVars({
      LLM_EXTRACTION: "bedrock:eu.anthropic.claude-haiku-4-5-v1:0",
      LLM_DRAFTING: "bedrock:eu.anthropic.claude-sonnet-4-5-v1:0",
      AWS_REGION: "eu-west-1",
      AWS_BEARER_TOKEN_BEDROCK: "bedrock-api-key-0123456789",
    });
    expect(client.isConfigured()).toBe(true);
  });
});
