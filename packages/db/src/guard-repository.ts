import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  isSupportedDex,
  type ExitTarget,
  type GuardMode,
  type SupportedDex
} from "@shear/core";
import { createDb, getDatabaseUrlFromEnv, type ShearDb } from "./client.js";
import { guards, type Guard, type GuardStatus } from "./schema.js";

const VALID_MODES: readonly GuardMode[] = ["watch", "ask", "auto"];
const VALID_EXIT_TARGETS: readonly ExitTarget[] = ["USDC", "SOL"];
const VALID_STATUSES: readonly GuardStatus[] = ["active", "paused", "triggered"];

export const MIN_SLIPPAGE_BPS = 10;
export const MAX_SLIPPAGE_BPS = 5000;
export const MIN_LP_REMOVE_THRESHOLD_PCT = 1;
export const MAX_LP_REMOVE_THRESHOLD_PCT = 90;

export class GuardValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GuardValidationError";
  }
}

export interface CreateGuardInput {
  walletAddress: string;
  poolAddress: string;
  tokenMint: string;
  tokenSymbol: string;
  dex: SupportedDex;
  mode?: GuardMode;
  slippageBps?: number;
  exitTarget?: ExitTarget;
  lpRemoveThresholdPct?: number;
  status?: GuardStatus;
}

export interface UpdateGuardInput {
  mode?: GuardMode;
  slippageBps?: number;
  exitTarget?: ExitTarget;
  lpRemoveThresholdPct?: number;
  status?: GuardStatus;
}

export interface GuardRepository {
  listByWallet(walletAddress: string): Promise<Guard[]>;
  getById(id: string): Promise<Guard | null>;
  upsert(input: CreateGuardInput): Promise<Guard>;
  update(id: string, input: UpdateGuardInput): Promise<Guard | null>;
  delete(id: string): Promise<boolean>;
}

export function validateCreateGuardInput(raw: Record<string, unknown>): CreateGuardInput {
  const walletAddress = typeof raw.walletAddress === "string" ? raw.walletAddress.trim() : "";
  const poolAddress = typeof raw.poolAddress === "string" ? raw.poolAddress.trim() : "";
  const tokenMint = typeof raw.tokenMint === "string" ? raw.tokenMint.trim() : "";
  const tokenSymbol = typeof raw.tokenSymbol === "string" ? raw.tokenSymbol.trim() : "";
  const dexRaw = typeof raw.dex === "string" ? raw.dex.trim().toLowerCase() : "";

  if (!walletAddress) throw new GuardValidationError("walletAddress is required.");
  if (!poolAddress) throw new GuardValidationError("poolAddress is required.");
  if (!tokenMint) throw new GuardValidationError("tokenMint is required.");
  if (!tokenSymbol) throw new GuardValidationError("tokenSymbol is required.");
  if (!isSupportedDex(dexRaw)) {
    throw new GuardValidationError(
      `Unsupported dex "${dexRaw}". Guards support only "pumpswap" or "meteora-damm-v2".`
    );
  }

  const mode = (raw.mode ?? "ask") as string;
  if (!VALID_MODES.includes(mode as GuardMode)) {
    throw new GuardValidationError(`Invalid mode "${mode}". Must be one of: watch, ask, auto.`);
  }

  const slippageBps = raw.slippageBps === undefined ? 150 : Number(raw.slippageBps);
  if (
    !Number.isInteger(slippageBps) ||
    slippageBps < MIN_SLIPPAGE_BPS ||
    slippageBps > MAX_SLIPPAGE_BPS
  ) {
    throw new GuardValidationError(
      `slippageBps must be an integer between ${MIN_SLIPPAGE_BPS} and ${MAX_SLIPPAGE_BPS}.`
    );
  }

  const exitTarget = (raw.exitTarget ?? "USDC") as string;
  if (!VALID_EXIT_TARGETS.includes(exitTarget as ExitTarget)) {
    throw new GuardValidationError(`Invalid exitTarget "${exitTarget}". Must be "USDC" or "SOL".`);
  }

  const lpRemoveThresholdPct =
    raw.lpRemoveThresholdPct === undefined ? 15 : Number(raw.lpRemoveThresholdPct);
  if (
    !Number.isFinite(lpRemoveThresholdPct) ||
    lpRemoveThresholdPct < MIN_LP_REMOVE_THRESHOLD_PCT ||
    lpRemoveThresholdPct > MAX_LP_REMOVE_THRESHOLD_PCT
  ) {
    throw new GuardValidationError(
      `lpRemoveThresholdPct must be between ${MIN_LP_REMOVE_THRESHOLD_PCT} and ${MAX_LP_REMOVE_THRESHOLD_PCT}.`
    );
  }

  const status = (raw.status ?? "active") as string;
  if (!VALID_STATUSES.includes(status as GuardStatus)) {
    throw new GuardValidationError(
      `Invalid status "${status}". Must be one of: active, paused, triggered.`
    );
  }

  return {
    walletAddress,
    poolAddress,
    tokenMint,
    tokenSymbol,
    dex: dexRaw,
    mode: mode as GuardMode,
    slippageBps,
    exitTarget: exitTarget as ExitTarget,
    lpRemoveThresholdPct,
    status: status as GuardStatus
  };
}

export function validateUpdateGuardInput(raw: Record<string, unknown>): UpdateGuardInput {
  const result: UpdateGuardInput = {};

  if (raw.mode !== undefined) {
    const mode = String(raw.mode);
    if (!VALID_MODES.includes(mode as GuardMode)) {
      throw new GuardValidationError(`Invalid mode "${mode}". Must be one of: watch, ask, auto.`);
    }
    result.mode = mode as GuardMode;
  }

  if (raw.slippageBps !== undefined) {
    const slippageBps = Number(raw.slippageBps);
    if (
      !Number.isInteger(slippageBps) ||
      slippageBps < MIN_SLIPPAGE_BPS ||
      slippageBps > MAX_SLIPPAGE_BPS
    ) {
      throw new GuardValidationError(
        `slippageBps must be an integer between ${MIN_SLIPPAGE_BPS} and ${MAX_SLIPPAGE_BPS}.`
      );
    }
    result.slippageBps = slippageBps;
  }

  if (raw.exitTarget !== undefined) {
    const exitTarget = String(raw.exitTarget);
    if (!VALID_EXIT_TARGETS.includes(exitTarget as ExitTarget)) {
      throw new GuardValidationError(
        `Invalid exitTarget "${exitTarget}". Must be "USDC" or "SOL".`
      );
    }
    result.exitTarget = exitTarget as ExitTarget;
  }

  if (raw.lpRemoveThresholdPct !== undefined) {
    const lpRemoveThresholdPct = Number(raw.lpRemoveThresholdPct);
    if (
      !Number.isFinite(lpRemoveThresholdPct) ||
      lpRemoveThresholdPct < MIN_LP_REMOVE_THRESHOLD_PCT ||
      lpRemoveThresholdPct > MAX_LP_REMOVE_THRESHOLD_PCT
    ) {
      throw new GuardValidationError(
        `lpRemoveThresholdPct must be between ${MIN_LP_REMOVE_THRESHOLD_PCT} and ${MAX_LP_REMOVE_THRESHOLD_PCT}.`
      );
    }
    result.lpRemoveThresholdPct = lpRemoveThresholdPct;
  }

  if (raw.status !== undefined) {
    const status = String(raw.status);
    if (!VALID_STATUSES.includes(status as GuardStatus)) {
      throw new GuardValidationError(
        `Invalid status "${status}". Must be one of: active, paused, triggered.`
      );
    }
    result.status = status as GuardStatus;
  }

  if (Object.keys(result).length === 0) {
    throw new GuardValidationError("At least one updatable guard field must be provided.");
  }

  return result;
}

export class MemoryGuardRepository implements GuardRepository {
  private readonly byId = new Map<string, Guard>();
  private readonly keyToId = new Map<string, string>();

  private compositeKey(walletAddress: string, poolAddress: string): string {
    return `${walletAddress}::${poolAddress}`;
  }

  async listByWallet(walletAddress: string): Promise<Guard[]> {
    const matches: Guard[] = [];
    for (const guard of this.byId.values()) {
      if (guard.walletAddress === walletAddress) {
        matches.push(guard);
      }
    }
    return matches.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async getById(id: string): Promise<Guard | null> {
    return this.byId.get(id) ?? null;
  }

  async upsert(input: CreateGuardInput): Promise<Guard> {
    const validated = validateCreateGuardInput(input as unknown as Record<string, unknown>);
    const key = this.compositeKey(validated.walletAddress, validated.poolAddress);
    const existingId = this.keyToId.get(key);
    const now = new Date();

    if (existingId) {
      const existing = this.byId.get(existingId)!;
      const updated: Guard = {
        ...existing,
        tokenMint: validated.tokenMint,
        tokenSymbol: validated.tokenSymbol,
        dex: validated.dex,
        mode: validated.mode ?? existing.mode,
        slippageBps: validated.slippageBps ?? existing.slippageBps,
        exitTarget: validated.exitTarget ?? existing.exitTarget,
        lpRemoveThresholdPct: validated.lpRemoveThresholdPct ?? existing.lpRemoveThresholdPct,
        status: validated.status ?? existing.status,
        updatedAt: now
      };
      this.byId.set(existingId, updated);
      return updated;
    }

    const created: Guard = {
      id: crypto.randomUUID(),
      walletAddress: validated.walletAddress,
      poolAddress: validated.poolAddress,
      tokenMint: validated.tokenMint,
      tokenSymbol: validated.tokenSymbol,
      dex: validated.dex,
      mode: validated.mode ?? "ask",
      slippageBps: validated.slippageBps ?? 150,
      exitTarget: validated.exitTarget ?? "USDC",
      lpRemoveThresholdPct: validated.lpRemoveThresholdPct ?? 15,
      status: validated.status ?? "active",
      createdAt: now,
      updatedAt: now
    };
    this.byId.set(created.id, created);
    this.keyToId.set(key, created.id);
    return created;
  }

  async update(id: string, input: UpdateGuardInput): Promise<Guard | null> {
    const existing = this.byId.get(id);
    if (!existing) return null;
    const validated = validateUpdateGuardInput(input as unknown as Record<string, unknown>);
    const updated: Guard = {
      ...existing,
      ...validated,
      updatedAt: new Date()
    };
    this.byId.set(id, updated);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const existing = this.byId.get(id);
    if (!existing) return false;
    this.byId.delete(id);
    this.keyToId.delete(this.compositeKey(existing.walletAddress, existing.poolAddress));
    return true;
  }
}

export class PostgresGuardRepository implements GuardRepository {
  constructor(private readonly db: ShearDb) {}

  async listByWallet(walletAddress: string): Promise<Guard[]> {
    return this.db
      .select()
      .from(guards)
      .where(eq(guards.walletAddress, walletAddress))
      .orderBy(desc(guards.updatedAt));
  }

  async getById(id: string): Promise<Guard | null> {
    const rows = await this.db.select().from(guards).where(eq(guards.id, id)).limit(1);
    return rows[0] ?? null;
  }

  async upsert(input: CreateGuardInput): Promise<Guard> {
    const validated = validateCreateGuardInput(input as unknown as Record<string, unknown>);
    const now = new Date();
    const rows = await this.db
      .insert(guards)
      .values({
        walletAddress: validated.walletAddress,
        poolAddress: validated.poolAddress,
        tokenMint: validated.tokenMint,
        tokenSymbol: validated.tokenSymbol,
        dex: validated.dex,
        mode: validated.mode ?? "ask",
        slippageBps: validated.slippageBps ?? 150,
        exitTarget: validated.exitTarget ?? "USDC",
        lpRemoveThresholdPct: validated.lpRemoveThresholdPct ?? 15,
        status: validated.status ?? "active",
        createdAt: now,
        updatedAt: now
      })
      .onConflictDoUpdate({
        target: [guards.walletAddress, guards.poolAddress],
        set: {
          tokenMint: validated.tokenMint,
          tokenSymbol: validated.tokenSymbol,
          dex: validated.dex,
          mode: validated.mode ?? "ask",
          slippageBps: validated.slippageBps ?? 150,
          exitTarget: validated.exitTarget ?? "USDC",
          lpRemoveThresholdPct: validated.lpRemoveThresholdPct ?? 15,
          status: validated.status ?? "active",
          updatedAt: now
        }
      })
      .returning();

    return rows[0]!;
  }

  async update(id: string, input: UpdateGuardInput): Promise<Guard | null> {
    const validated = validateUpdateGuardInput(input as unknown as Record<string, unknown>);
    const rows = await this.db
      .update(guards)
      .set({
        ...validated,
        updatedAt: new Date()
      })
      .where(eq(guards.id, id))
      .returning();

    return rows[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(guards)
      .where(eq(guards.id, id))
      .returning({ id: guards.id });
    return rows.length > 0;
  }
}

export function createGuardRepositoryFromEnv(
  env: Record<string, string | undefined> = process.env
): GuardRepository {
  const url = getDatabaseUrlFromEnv(env);
  if (url) {
    return new PostgresGuardRepository(createDb(url));
  }
  return new MemoryGuardRepository();
}
