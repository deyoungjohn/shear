import path from "node:path";
import { formatAuditReportMarkdown, runSubmissionAudit } from "./audit-submission-lib.js";

const repoRoot = path.resolve(process.cwd());
const report = runSubmissionAudit(repoRoot);
console.log(formatAuditReportMarkdown(report));

if (!report.passed) {
  process.exitCode = 1;
}
