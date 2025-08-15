import { describe, it, expect, beforeEach } from "vitest";
import { Buffer } from "buffer";

interface Contribution {
  contributor: string;
  dataHash: Buffer;
  metadata: string;
  proof: Buffer;
  timestamp: bigint;
  consentGiven: boolean;
  usageCount: bigint;
  lastUsedBlock: bigint;
}

interface UsageLog {
  user: string;
  block: bigint;
  amount: bigint;
}

interface MockContract {
  admin: string;
  oracle: string;
  paused: boolean;
  contractVersion: bigint;
  totalContributions: bigint;
  multiSigThreshold: bigint;
  contributions: Map<bigint, Contribution>;
  contributionByHash: Map<string, bigint>;
  contributionsByContributor: Map<string, bigint[]>;
  usageHistory: Map<bigint, UsageLog[]>;
  HASH_LEN: number;
  PROOF_MIN_LEN: number;
  MAX_METADATA_LEN: number;

  isAdmin(caller: string): boolean;
  isOracle(caller: string): boolean;
  setPaused(caller: string, pause: boolean): { value: boolean } | { error: number };
  transferAdmin(caller: string, newAdmin: string): { value: boolean } | { error: number };
  setOracle(caller: string, newOracle: string): { value: boolean } | { error: number };
  upgradeVersion(caller: string, newVersion: bigint): { value: boolean } | { error: number };
  submitContribution(
    caller: string,
    dataHash: Buffer,
    metadata: string,
    proof: Buffer,
    consent: boolean
  ): { value: bigint } | { error: number };
  revokeConsent(caller: string, id: bigint): { value: boolean } | { error: number };
  recordUsage(caller: string, id: bigint, usageAmount: bigint): { value: boolean } | { error: number };
  getContribution(id: bigint): { value: Contribution | undefined };
  getContributionsByContributor(contributor: string): { value: bigint[] | undefined };
  getUsageHistory(id: bigint): { value: UsageLog[] | undefined };
  batchSubmitContributions(
    caller: string,
    entries: Array<{ hash: Buffer; meta: string; proof: Buffer; consent: boolean }>
  ): { value: bigint } | { error: number };
}

const mockContract: MockContract = {
  admin: "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM",
  oracle: "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM",
  paused: false,
  contractVersion: 1n,
  totalContributions: 0n,
  multiSigThreshold: 2n,
  contributions: new Map(),
  contributionByHash: new Map(),
  contributionsByContributor: new Map(),
  usageHistory: new Map(),
  HASH_LEN: 32,
  PROOF_MIN_LEN: 64,
  MAX_METADATA_LEN: 1024,

  isAdmin(caller: string) {
    return caller === this.admin;
  },

  isOracle(caller: string) {
    return caller === this.oracle;
  },

  setPaused(caller: string, pause: boolean) {
    if (!this.isAdmin(caller)) return { error: 100 };
    this.paused = pause;
    return { value: pause };
  },

  transferAdmin(caller: string, newAdmin: string) {
    if (!this.isAdmin(caller)) return { error: 100 };
    if (newAdmin === "SP000000000000000000002Q6VF78") return { error: 105 };
    this.admin = newAdmin;
    return { value: true };
  },

  setOracle(caller: string, newOracle: string) {
    if (!this.isAdmin(caller)) return { error: 100 };
    if (newOracle === "SP000000000000000000002Q6VF78") return { error: 105 };
    this.oracle = newOracle;
    return { value: true };
  },

  upgradeVersion(caller: string, newVersion: bigint) {
    if (!this.isAdmin(caller)) return { error: 100 };
    if (newVersion <= this.contractVersion) return { error: 110 };
    this.contractVersion = newVersion;
    return { value: true };
  },

  submitContribution(
    caller: string,
    dataHash: Buffer,
    metadata: string,
    proof: Buffer,
    consent: boolean
  ) {
    if (this.paused) return { error: 104 };
    if (dataHash.length !== this.HASH_LEN) return { error: 101 };
    if (proof.length < this.PROOF_MIN_LEN) return { error: 102 };
    if (Buffer.from(metadata, "utf8").length > this.MAX_METADATA_LEN) return { error: 106 };
    const hashHex = dataHash.toString("hex");
    if (this.contributionByHash.has(hashHex)) return { error: 103 };

    const id = this.totalContributions + 1n;
    const timestamp = 100n; // Mock block-height
    this.contributions.set(id, {
      contributor: caller,
      dataHash,
      metadata,
      proof,
      timestamp,
      consentGiven: consent,
      usageCount: 0n,
      lastUsedBlock: 0n,
    });
    this.contributionByHash.set(hashHex, id);
    const userContribs = this.contributionsByContributor.get(caller) || [];
    userContribs.push(id);
    this.contributionsByContributor.set(caller, userContribs);
    this.totalContributions = id;
    return { value: id };
  },

  revokeConsent(caller: string, id: bigint) {
    if (this.paused) return { error: 104 };
    const contrib = this.contributions.get(id);
    if (!contrib) return { error: 107 };
    if (contrib.contributor !== caller) return { error: 100 };
    if (!contrib.consentGiven) return { error: 100 };
    this.contributions.set(id, { ...contrib, consentGiven: false });
    return { value: true };
  },

  recordUsage(caller: string, id: bigint, usageAmount: bigint) {
    if (!this.isOracle(caller)) return { error: 100 };
    if (usageAmount <= 0n) return { error: 108 };
    const contrib = this.contributions.get(id);
    if (!contrib) return { error: 107 };
    if (!contrib.consentGiven) return { error: 100 };
    const newCount = contrib.usageCount + 1n;
    const block = 200n; // Mock block
    this.contributions.set(id, { ...contrib, usageCount: newCount, lastUsedBlock: block });
    const logs = this.usageHistory.get(id) || [];
    logs.push({ user: caller, block, amount: usageAmount });
    this.usageHistory.set(id, logs);
    return { value: true };
  },

  getContribution(id: bigint) {
    return { value: this.contributions.get(id) };
  },

  getContributionsByContributor(contributor: string) {
    return { value: this.contributionsByContributor.get(contributor) };
  },

  getUsageHistory(id: bigint) {
    return { value: this.usageHistory.get(id) };
  },

  batchSubmitContributions(
    caller: string,
    entries: Array<{ hash: Buffer; meta: string; proof: Buffer; consent: boolean }>
  ) {
    if (this.paused) return { error: 104 };
    let count = 0n;
    for (const entry of entries) {
      const result = this.submitContribution(caller, entry.hash, entry.meta, entry.proof, entry.consent);
      if ("error" in result) return result;
      count += 1n;
    }
    return { value: count };
  },
};

describe("DataVault AI Contribution Registry", () => {
  beforeEach(() => {
    mockContract.admin = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM";
    mockContract.oracle = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM";
    mockContract.paused = false;
    mockContract.contractVersion = 1n;
    mockContract.totalContributions = 0n;
    mockContract.contributions = new Map();
    mockContract.contributionByHash = new Map();
    mockContract.contributionsByContributor = new Map();
    mockContract.usageHistory = new Map();
  });

  it("should allow admin to transfer admin rights", () => {
    const result = mockContract.transferAdmin(mockContract.admin, "ST2NEWADMIN");
    expect(result).toEqual({ value: true });
    expect(mockContract.admin).toBe("ST2NEWADMIN");
  });

  it("should prevent non-admin from transferring admin", () => {
    const result = mockContract.transferAdmin("STUNAUTHORIZED", "ST2NEWADMIN");
    expect(result).toEqual({ error: 100 });
  });

  it("should prevent zero address for admin", () => {
    const result = mockContract.transferAdmin(mockContract.admin, "SP000000000000000000002Q6VF78");
    expect(result).toEqual({ error: 105 });
  });

  it("should submit a contribution successfully", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    expect(result).toEqual({ value: 1n });
    const contrib = mockContract.getContribution(1n).value;
    expect(contrib?.contributor).toBe("STCONTRIBUTOR");
    expect(contrib?.consentGiven).toBe(true);
    expect(contrib?.dataHash).toEqual(dataHash);
    expect(mockContract.contributionsByContributor.get("STCONTRIBUTOR")).toEqual([1n]);
  });

  it("should prevent submission with invalid hash length", () => {
    const dataHash = Buffer.alloc(31, "short");
    const proof = Buffer.alloc(64, "proof");
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    expect(result).toEqual({ error: 101 });
  });

  it("should prevent submission with invalid proof length", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(63, "short");
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    expect(result).toEqual({ error: 102 });
  });

  it("should prevent submission with oversized metadata", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    const metadata = "x".repeat(1025);
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, metadata, proof, true);
    expect(result).toEqual({ error: 106 });
  });

  it("should prevent duplicate submission by hash", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    expect(result).toEqual({ error: 103 });
  });

  it("should revoke consent successfully", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.revokeConsent("STCONTRIBUTOR", 1n);
    expect(result).toEqual({ value: true });
    const contrib = mockContract.getContribution(1n).value;
    expect(contrib?.consentGiven).toBe(false);
  });

  it("should prevent revoke by non-owner", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.revokeConsent("STUNAUTHORIZED", 1n);
    expect(result).toEqual({ error: 100 });
  });

  it("should prevent revoke for non-existent contribution", () => {
    const result = mockContract.revokeConsent("STCONTRIBUTOR", 1n);
    expect(result).toEqual({ error: 107 });
  });

  it("should record usage by oracle", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.recordUsage(mockContract.oracle, 1n, 10n);
    expect(result).toEqual({ value: true });
    const contrib = mockContract.getContribution(1n).value;
    expect(contrib?.usageCount).toBe(1n);
    expect(contrib?.lastUsedBlock).toBe(200n);
    const logs = mockContract.getUsageHistory(1n).value;
    expect(logs?.[0].amount).toBe(10n);
  });

  it("should prevent usage recording without consent", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, false);
    const result = mockContract.recordUsage(mockContract.oracle, 1n, 10n);
    expect(result).toEqual({ error: 100 });
  });

  it("should prevent non-oracle from recording usage", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.recordUsage("STUNAUTHORIZED", 1n, 10n);
    expect(result).toEqual({ error: 100 });
  });

  it("should prevent usage with zero amount", () => {
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    const result = mockContract.recordUsage(mockContract.oracle, 1n, 0n);
    expect(result).toEqual({ error: 108 });
  });

  it("should not allow actions when paused", () => {
    mockContract.setPaused(mockContract.admin, true);
    const dataHash = Buffer.alloc(32, "hash");
    const proof = Buffer.alloc(64, "proof");
    const result = mockContract.submitContribution("STCONTRIBUTOR", dataHash, "metadata", proof, true);
    expect(result).toEqual({ error: 104 });
  });

  it("should upgrade version successfully", () => {
    const result = mockContract.upgradeVersion(mockContract.admin, 2n);
    expect(result).toEqual({ value: true });
    expect(mockContract.contractVersion).toBe(2n);
  });

  it("should prevent downgrading version", () => {
    const result = mockContract.upgradeVersion(mockContract.admin, 1n);
    expect(result).toEqual({ error: 110 });
  });

  it("should handle batch submissions", () => {
    const entries = [
      { hash: Buffer.alloc(32, "hash1"), meta: "meta1", proof: Buffer.alloc(64, "proof1"), consent: true },
      { hash: Buffer.alloc(32, "hash2"), meta: "meta2", proof: Buffer.alloc(64, "proof2"), consent: true },
    ];
    const result = mockContract.batchSubmitContributions("STCONTRIBUTOR", entries);
    expect(result).toEqual({ value: 2n });
    expect(mockContract.totalContributions).toBe(2n);
    expect(mockContract.getContribution(1n).value?.metadata).toBe("meta1");
    expect(mockContract.getContribution(2n).value?.metadata).toBe("meta2");
  });
});