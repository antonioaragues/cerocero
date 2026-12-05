import { describe, expect, it, vi } from "vitest";
import { inlineSteps } from "../src/adapters/inline/steps.ts";
import { workflowStepConfig, workflowSteps } from "../src/adapters/cloudflare/jobs.ts";
import type { WorkflowStep } from "cloudflare:workers";

describe("inlineSteps", () => {
  const quiet = { baseDelayMs: 1, log: () => {} };

  it("runs a step and returns its JSON-safe result", async () => {
    const steps = inlineSteps(quiet);
    expect(await steps.do("a", async () => ({ n: 1, at: new Date(0) }))).toEqual({ n: 1, at: "1970-01-01T00:00:00.000Z" });
  });

  it("retries a failing step up to the configured attempts", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("feed caído")).mockResolvedValue("ok");
    expect(await inlineSteps(quiet).do("ingest", { retries: 2 }, fn)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up after the last retry", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("sin red"));
    await expect(inlineSteps(quiet).do("ingest", { retries: 1 }, fn)).rejects.toThrow("sin red");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("fails an attempt that exceeds its timeout", async () => {
    const slow = () => new Promise((resolve) => setTimeout(resolve, 50));
    await expect(inlineSteps(quiet).do("draft", { timeoutMs: 5 }, slow)).rejects.toThrow(/superó/);
  });
});

describe("Cloudflare Workflows behind StepRunner", () => {
  it("maps retries and timeout to the Workflows step config", () => {
    expect(workflowStepConfig({ retries: 2, timeoutMs: 360_000 })).toEqual({
      retries: { limit: 2, delay: "5 seconds", backoff: "exponential" },
      timeout: 360_000,
    });
  });

  it("passes the config only when the step has options", async () => {
    const doFn = vi.fn(async (_name: string, ...rest: unknown[]) => (rest.at(-1) as () => Promise<unknown>)());
    const steps = workflowSteps({ do: doFn } as unknown as WorkflowStep);
    await steps.do("seed", async () => 1);
    await steps.do("ingest", { retries: 1 }, async () => 2);
    expect(doFn.mock.calls[0]).toHaveLength(2);
    expect(doFn.mock.calls[1]?.[1]).toMatchObject({ retries: { limit: 1 } });
  });
});
