import http, { type Server } from "node:http";
import type { CreditBudgetStatus } from "@shear/cg";

export interface WorkerHealthSnapshot {
  ok: boolean;
  service: string;
  wsConnected: boolean;
  subscribedPools: number;
  reconnectCount: number;
  activeReactivePolls: number;
  lastCreditStatus: CreditBudgetStatus | null;
  uptimeSec: number;
}

export function createHealthServer(
  getSnapshot: () => Omit<WorkerHealthSnapshot, "uptimeSec" | "service">,
  startedAtMs = Date.now()
): Server {
  return http.createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && urlPath === "/health") {
      const snap = getSnapshot();
      const payload: WorkerHealthSnapshot = {
        service: "@shear/worker",
        ...snap,
        uptimeSec: Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000))
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });
}
