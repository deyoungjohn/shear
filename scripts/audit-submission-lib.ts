import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface AuditGateResult {
  id: string;
  label: string;
  passed: boolean;
  details: string;
}

export interface SubmissionAuditReport {
  passed: boolean;
  gates: AuditGateResult[];
}

const SECRET_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "CoinGecko Pro Key (CG-...)", regex: /\bCG-[A-Za-z0-9]{20,}\b/ },
  { name: "GitHub PAT (ghp_...)", regex: /\bghp_[A-Za-z0-9]{30,}\b/ },
  { name: "OpenAI Secret Key (sk-...)", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  {
    name: "NEXT_PUBLIC server secret exposure",
    regex: /\bNEXT_PUBLIC_(?:CG_PRO_API_KEY|AUTO_DELEGATE_PRIVATE_KEY)\b/
  }
];

export function scanContentForSecrets(content: string, filePath: string): string[] {
  const findings: string[] = [];
  // Ignore test fixtures specifically asserting secret-scanner regexes
  if (filePath.endsWith("audit-submission.test.ts") || filePath.endsWith("audit-submission-lib.ts")) {
    return findings;
  }

  for (const pat of SECRET_PATTERNS) {
    if (pat.regex.test(content)) {
      findings.push(`${filePath}: matched ${pat.name}`);
    }
  }
  return findings;
}

export function checkClientSecretExposure(content: string, filePath: string): string[] {
  const findings: string[] = [];
  const trimmed = content.trimStart();
  const isClientFile =
    trimmed.startsWith('"use client"') || trimmed.startsWith("'use client'");
  if (!isClientFile) return findings;

  if (/\bCG_PRO_API_KEY\b/.test(content)) {
    findings.push(`${filePath}: client component references CG_PRO_API_KEY`);
  }
  if (/\bAUTO_DELEGATE_PRIVATE_KEY\b/.test(content)) {
    findings.push(`${filePath}: client component references AUTO_DELEGATE_PRIVATE_KEY`);
  }
  return findings;
}

function listTrackedFiles(repoRoot: string): string[] {
  try {
    const out = execFileSync("git", ["ls-files"], {
      cwd: repoRoot,
      encoding: "utf8"
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function runSubmissionAudit(repoRoot: string): SubmissionAuditReport {
  const gates: AuditGateResult[] = [];
  const trackedFiles = listTrackedFiles(repoRoot);

  // Gate 1: Zero tracked .env files & zero leaked secret patterns
  const trackedEnvFiles = trackedFiles.filter(
    (f) => /(^|\/)\.env($|\.)/.test(f) && !f.endsWith(".env.example")
  );
  const secretFindings: string[] = [];
  const clientExposureFindings: string[] = [];

  for (const rel of trackedFiles) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    if (rel === "package-lock.json" || /\.(png|jpg|jpeg|gif|ico|woff2?|zip|bundle)$/i.test(rel)) {
      continue;
    }
    const content = fs.readFileSync(abs, "utf8");
    secretFindings.push(...scanContentForSecrets(content, rel));
    clientExposureFindings.push(...checkClientSecretExposure(content, rel));
  }

  gates.push({
    id: "GATE-1",
    label: "Zero tracked .env files & zero leaked secrets",
    passed: trackedEnvFiles.length === 0 && secretFindings.length === 0,
    details:
      trackedEnvFiles.length === 0 && secretFindings.length === 0
        ? `Scanned ${trackedFiles.length} tracked files: 0 .env files, 0 secret leaks.`
        : [...trackedEnvFiles.map((f) => `Tracked env file: ${f}`), ...secretFindings].join("; ")
  });

  // Gate 2: Server-only key isolation (no NEXT_PUBLIC_* or "use client" references)
  gates.push({
    id: "GATE-2",
    label: "Server-only API & delegate key isolation",
    passed: clientExposureFindings.length === 0,
    details:
      clientExposureFindings.length === 0
        ? "Zero client components reference CG_PRO_API_KEY or AUTO_DELEGATE_PRIVATE_KEY."
        : clientExposureFindings.join("; ")
  });

  // Gate 3: Mandatory <CgAttribution /> on all 4 data views
  const requiredAttributionViews = [
    "apps/web/src/components/ShearDashboard.tsx",
    "apps/web/src/components/StonkPoolsView.tsx",
    "apps/web/src/components/ReplayLabView.tsx",
    "apps/web/src/components/LiveFeedReceiptsView.tsx"
  ];
  const missingAttribution: string[] = [];
  for (const rel of requiredAttributionViews) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs) || !fs.readFileSync(abs, "utf8").includes("<CgAttribution")) {
      missingAttribution.push(rel);
    }
  }
  gates.push({
    id: "GATE-3",
    label: "Visible <CgAttribution /> across all 4 UI views",
    passed: missingAttribution.length === 0,
    details:
      missingAttribution.length === 0
        ? "Verified <CgAttribution /> in Wallet Scanner, Stonk Pools, Replay Lab, and Live Feed & Receipts."
        : `Missing <CgAttribution in: ${missingAttribution.join(", ")}`
  });

  // Gate 4: Judge-ready README.md mandatory sections
  const readmePath = path.join(repoRoot, "README.md");
  const readmeContent = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, "utf8") : "";
  const requiredReadmeMarkers = [
    "How CoinGecko API is used",
    "How Solana is used",
    "Data by [CoinGecko API]",
    "npm install"
  ];
  const missingReadme = requiredReadmeMarkers.filter((m) => !readmeContent.includes(m));
  gates.push({
    id: "GATE-4",
    label: "README.md contains all mandatory Long Tail sections",
    passed: missingReadme.length === 0,
    details:
      missingReadme.length === 0
        ? "Verified How CoinGecko API is used, How Solana is used, attribution, and one-command setup."
        : `README.md missing: ${missingReadme.join(", ")}`
  });

  // Gate 5: .env.example exists & clean
  const envExamplePath = path.join(repoRoot, ".env.example");
  const envExampleExists = fs.existsSync(envExamplePath);
  const envExampleSecrets = envExampleExists
    ? scanContentForSecrets(fs.readFileSync(envExamplePath, "utf8"), ".env.example")
    : [".env.example missing"];
  gates.push({
    id: "GATE-5",
    label: ".env.example present with placeholder values only",
    passed: envExampleExists && envExampleSecrets.length === 0,
    details:
      envExampleExists && envExampleSecrets.length === 0
        ? ".env.example present and clean."
        : envExampleSecrets.join("; ")
  });

  // Gate 6: Solana Actions / Blinks routes present & exporting OPTIONS/GET/POST
  const actionsJsonPath = path.join(repoRoot, "apps/web/src/app/actions.json/route.ts");
  const blinkExitPath = path.join(repoRoot, "apps/web/src/app/api/actions/exit/[pool]/route.ts");
  const missingBlink: string[] = [];
  if (!fs.existsSync(actionsJsonPath)) {
    missingBlink.push("actions.json/route.ts missing");
  } else {
    const txt = fs.readFileSync(actionsJsonPath, "utf8");
    if (!txt.includes("export async function GET") || !txt.includes("export async function OPTIONS")) {
      missingBlink.push("actions.json missing GET/OPTIONS");
    }
  }
  if (!fs.existsSync(blinkExitPath)) {
    missingBlink.push("api/actions/exit/[pool]/route.ts missing");
  } else {
    const txt = fs.readFileSync(blinkExitPath, "utf8");
    if (
      !txt.includes("export async function GET") ||
      !txt.includes("export async function POST") ||
      !txt.includes("export async function OPTIONS")
    ) {
      missingBlink.push("api/actions/exit/[pool] missing GET/POST/OPTIONS");
    }
  }
  gates.push({
    id: "GATE-6",
    label: "Solana Actions / Blinks endpoints verified",
    passed: missingBlink.length === 0,
    details:
      missingBlink.length === 0
        ? "Verified /actions.json (GET/OPTIONS) and /api/actions/exit/[pool] (GET/POST/OPTIONS)."
        : missingBlink.join("; ")
  });

  return {
    passed: gates.every((g) => g.passed),
    gates
  };
}

export function formatAuditReportMarkdown(report: SubmissionAuditReport): string {
  const lines = [
    "# Shear — Long Tail Hackathon Submission Audit",
    "",
    `**Overall Status:** ${report.passed ? "PASS (ALL GATES GREEN)" : "FAIL"}`,
    "",
    "| Gate | Check | Status | Details |",
    "| :--- | :--- | :--- | :--- |"
  ];
  for (const g of report.gates) {
    lines.push(`| ${g.id} | ${g.label} | ${g.passed ? "PASS" : "FAIL"} | ${g.details} |`);
  }
  return lines.join("\n");
}
