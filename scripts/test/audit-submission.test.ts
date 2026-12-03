import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkClientSecretExposure,
  runSubmissionAudit,
  scanContentForSecrets
} from "../audit-submission-lib.js";

describe("Phase 7 — Submission Compliance & Security Audit", () => {
  it("passes all 6 Long Tail submission gates on the deyoungjohn/shear repo", () => {
    const repoRoot = path.resolve(process.cwd());
    const report = runSubmissionAudit(repoRoot);
    for (const gate of report.gates) {
      expect(gate.passed, `${gate.id} failed: ${gate.details}`).toBe(true);
    }
    expect(report.passed).toBe(true);
  });

  it("catches intentionally leaked secrets and client-side API key references", () => {
    const leakedNextPublic = scanContentForSecrets(
      "const k = process.env.NEXT_PUBLIC_CG_PRO_API_KEY;",
      "apps/web/src/bad.ts"
    );
    expect(leakedNextPublic.length).toBeGreaterThan(0);

    const leakedPat = scanContentForSecrets(
      "const token = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz1234';",
      "apps/worker/src/bad.ts"
    );
    expect(leakedPat.length).toBeGreaterThan(0);

    const clientLeak = checkClientSecretExposure(
      '"use client";\nconst key = process.env.CG_PRO_API_KEY;',
      "apps/web/src/components/BadClient.tsx"
    );
    expect(clientLeak.length).toBeGreaterThan(0);
  });
});
