import { describe, expect, it } from "vitest";
import { sanitizeClaimGroups } from "../src/pipeline/reconcile.ts";
import type { ReconcilableClaim } from "../src/db/repository.ts";

const claim = (id: string, kind: "hecho" | "declaracion", origins: string[]): ReconcilableClaim => ({
  id,
  text: `Afirmación ${id}`,
  kind,
  speaker: null,
  origins,
});

describe("sanitizeClaimGroups (§3.1 corroboration)", () => {
  const claims = [
    claim("c0", "hecho", ["source:elpais"]),
    claim("c1", "hecho", ["source:abc"]),
    claim("c2", "declaracion", ["source:rtve"]),
    claim("c3", "hecho", ["source:elpais"]),
    claim("c4", "hecho", ["wire:efe"]),
  ];

  it("keeps groups of the same kind that bring independent origins together", () => {
    expect(sanitizeClaimGroups([[1, 0]], claims)).toEqual([["c0", "c1"]]);
  });

  it("never merges a fact with a statement", () => {
    expect(sanitizeClaimGroups([[0, 2]], claims)).toEqual([]);
  });

  it("ignores merges that add no new origin", () => {
    expect(sanitizeClaimGroups([[0, 3]], claims)).toEqual([]);
  });

  it("drops out-of-range indices and never reuses a claim in two groups", () => {
    expect(sanitizeClaimGroups([[0, 1, 99], [1, 4]], claims)).toEqual([["c0", "c1"]]);
  });
});
