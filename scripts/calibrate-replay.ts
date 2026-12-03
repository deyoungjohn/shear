import { runCalibrationSuite } from "../apps/web/src/lib/replay-calibration.js";
import { loadReplayDataset } from "../apps/web/src/lib/replay-store.js";

async function main(): Promise<void> {
  const dataset = await loadReplayDataset();
  const suite = runCalibrationSuite(dataset.items);
  const m = suite.metrics;

  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

  console.log("# Shear Replay Lab — 60-Token Empirical Calibration Summary\n");
  console.log(`- **Dataset Source:** ${dataset.source}`);
  console.log(`- **Total Fixtures:** ${m.totalFixtures} (${m.rugCount} rugs / ${m.healthyCount} healthy)`);
  console.log(`- **Featured Flagship Rugs:** ${suite.featuredSlugs.join(", ")}\n`);

  console.log("## Confusion Matrix\n");
  console.log("| Metric | Count |");
  console.log("| :--- | :--- |");
  console.log(`| True Positives (TP — Rug caught) | ${m.tp} |`);
  console.log(`| False Negatives (FN — Rug missed) | ${m.fn} |`);
  console.log(`| True Negatives (TN — Healthy held) | ${m.tn} |`);
  console.log(`| False Positives (FP — Healthy exited) | ${m.fp} |\n`);

  console.log("## Aggregate Performance\n");
  console.log("| Metric | Value |");
  console.log("| :--- | :--- |");
  console.log(`| Precision | ${pct(m.precision)} |`);
  console.log(`| Recall | ${pct(m.recall)} |`);
  console.log(`| F1 Score | ${pct(m.f1)} |`);
  console.log(`| False Positive Rate (FPR) | ${pct(m.falsePositiveRate)} |`);
  console.log(
    `| Median Lead Time Before Collapse | ${m.medianLeadTimeSec ?? "N/A"}s / ${m.medianLeadBlocks ?? "N/A"} blocks |`
  );
}

main().catch((err) => {
  console.error("[replay:calibrate] Fatal error:", err);
  process.exitCode = 1;
});
