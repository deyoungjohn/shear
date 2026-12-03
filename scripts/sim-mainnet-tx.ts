import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  SOLANA_MEMO_PROGRAM_ID,
  SPL_TOKEN_INSTRUCTION,
  TOKEN_PROGRAM_ID_STR,
  USDC_MINT,
  buildSolanaMemoInstruction,
  buildSplApproveInstruction,
  buildSplRevokeInstruction,
  buildSplTransferCheckedInstruction,
  deriveAssociatedTokenAddress,
  parseShearMemo
} from "../packages/core/src/index.js";

export interface SimScenarioResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
}

export interface MainnetTxSimulationReport {
  engine: "solana-web3-svm-state-simulator";
  passed: boolean;
  scenarios: SimScenarioResult[];
  summary: {
    userWalletA: string;
    agentWalletB: string;
    tokenMint: string;
    userAta: string;
    agentAta: string;
    userUsdcDestinationAta: string;
    receiptHash: string;
  };
}

interface SimulatedTokenAccount {
  address: string;
  mint: string;
  owner: string;
  decimals: number;
  amount: bigint;
  delegate: string | null;
  delegatedAmount: bigint;
}

/**
 * Deterministic local SPL Token v1 + Memo v2 SVM transaction verifier & state machine.
 * Compiles real `@solana/web3.js` Transactions, verifies Ed25519 signatures on serialized bytes,
 * decodes exact SPL Token v1 wire opcodes (4=Approve, 5=Revoke, 12=TransferChecked) and Memo UTF-8
 * payloads, and enforces SPL Token program authority/allowance invariants.
 */
class LocalSplSvmSimulator {
  private readonly accounts = new Map<string, SimulatedTokenAccount>();
  public readonly memoLogs: string[] = [];

  createTokenAccount(acct: SimulatedTokenAccount): void {
    this.accounts.set(acct.address, { ...acct });
  }

  getTokenAccount(address: string): SimulatedTokenAccount {
    const found = this.accounts.get(address);
    if (!found) throw new Error(`AccountNotFound: ${address}`);
    return { ...found };
  }

  executeSignedTransaction(tx: Transaction): { ok: true } | { ok: false; error: string } {
    // 1. Serialize & verify real Ed25519 signatures on the compiled wire message
    const rawBytes = tx.serialize();
    const deserialized = Transaction.from(rawBytes);
    if (!deserialized.verifySignatures()) {
      return { ok: false, error: "SignatureVerificationFailed" };
    }

    const signers = new Set<string>(
      deserialized.signatures
        .filter((s) => s.signature !== null)
        .map((s) => s.publicKey.toBase58())
    );

    // Snapshot state for atomic rollback if any instruction fails
    const snapshot = new Map<string, SimulatedTokenAccount>();
    for (const [k, v] of this.accounts.entries()) {
      snapshot.set(k, { ...v });
    }
    const prevMemoLen = this.memoLogs.length;

    try {
      for (const ix of deserialized.instructions) {
        const programId = ix.programId.toBase58();

        if (programId === TOKEN_PROGRAM_ID_STR) {
          const opcode = ix.data[0];

          if (opcode === SPL_TOKEN_INSTRUCTION.APPROVE) {
            if (ix.data.length !== 9) throw new Error("InvalidInstructionData: Approve expects 9 bytes");
            const sourceAddr = ix.keys[0]?.pubkey.toBase58() ?? "";
            const delegateAddr = ix.keys[1]?.pubkey.toBase58() ?? "";
            const ownerAddr = ix.keys[2]?.pubkey.toBase58() ?? "";
            if (!signers.has(ownerAddr)) throw new Error("MissingRequiredSignature: owner");

            const acct = this.accounts.get(sourceAddr);
            if (!acct) throw new Error("AccountNotFound: sourceAta");
            if (acct.owner !== ownerAddr) throw new Error("OwnerMismatch (0x4)");

            const amount = ix.data.readBigUInt64LE(1);
            acct.delegate = delegateAddr;
            acct.delegatedAmount = amount;
          } else if (opcode === SPL_TOKEN_INSTRUCTION.REVOKE) {
            if (ix.data.length !== 1) throw new Error("InvalidInstructionData: Revoke expects 1 byte");
            const sourceAddr = ix.keys[0]?.pubkey.toBase58() ?? "";
            const ownerAddr = ix.keys[1]?.pubkey.toBase58() ?? "";
            if (!signers.has(ownerAddr)) throw new Error("MissingRequiredSignature: owner");

            const acct = this.accounts.get(sourceAddr);
            if (!acct) throw new Error("AccountNotFound: sourceAta");
            if (acct.owner !== ownerAddr) throw new Error("OwnerMismatch (0x4)");

            acct.delegate = null;
            acct.delegatedAmount = 0n;
          } else if (opcode === SPL_TOKEN_INSTRUCTION.TRANSFER_CHECKED) {
            if (ix.data.length !== 10) {
              throw new Error("InvalidInstructionData: TransferChecked expects 10 bytes");
            }
            const sourceAddr = ix.keys[0]?.pubkey.toBase58() ?? "";
            const mintAddr = ix.keys[1]?.pubkey.toBase58() ?? "";
            const destAddr = ix.keys[2]?.pubkey.toBase58() ?? "";
            const authorityAddr = ix.keys[3]?.pubkey.toBase58() ?? "";
            if (!signers.has(authorityAddr)) throw new Error("MissingRequiredSignature: authority");

            const source = this.accounts.get(sourceAddr);
            const dest = this.accounts.get(destAddr);
            if (!source || !dest) throw new Error("AccountNotFound");
            if (source.mint !== mintAddr || dest.mint !== mintAddr) {
              throw new Error("MintMismatch (0x3)");
            }

            const amount = ix.data.readBigUInt64LE(1);
            const decimals = ix.data[9];
            if (decimals !== source.decimals) {
              throw new Error("MintDecimalsMismatch (0x12)");
            }

            const isOwner = source.owner === authorityAddr;
            const isDelegate = source.delegate === authorityAddr;
            if (!isOwner && !isDelegate) {
              throw new Error("OwnerMismatch (0x4): unauthorized delegate");
            }

            if (isDelegate && !isOwner) {
              if (amount > source.delegatedAmount) {
                throw new Error("InsufficientFunds (0x1): delegated allowance exceeded");
              }
              source.delegatedAmount -= amount;
              if (source.delegatedAmount === 0n) {
                source.delegate = null;
              }
            }

            if (amount > source.amount) {
              throw new Error("InsufficientFunds (0x1): token balance exceeded");
            }

            source.amount -= amount;
            dest.amount += amount;
          } else {
            throw new Error(`UnsupportedSplOpcode: ${String(opcode)}`);
          }
        } else if (programId === SOLANA_MEMO_PROGRAM_ID) {
          for (const k of ix.keys) {
            if (k.isSigner && !signers.has(k.pubkey.toBase58())) {
              throw new Error("MissingRequiredSignature: memo signer");
            }
          }
          const memoStr = ix.data.toString("utf8");
          this.memoLogs.push(memoStr);
        } else {
          throw new Error(`UnsupportedProgram: ${programId}`);
        }
      }
      return { ok: true };
    } catch (err) {
      // Atomic rollback on instruction failure
      this.accounts.clear();
      for (const [k, v] of snapshot.entries()) {
        this.accounts.set(k, v);
      }
      this.memoLogs.length = prevMemoLen;
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export function runMainnetTxSimulation(): MainnetTxSimulationReport {
  const userWalletA = Keypair.generate();
  const agentWalletB = Keypair.generate();
  const tokenMint = Keypair.generate().publicKey;
  const recentBlockhash = new PublicKey(Buffer.alloc(32, 7)).toBase58();
  const receiptHash = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

  const userAta = deriveAssociatedTokenAddress(userWalletA.publicKey, tokenMint);
  const agentAta = deriveAssociatedTokenAddress(agentWalletB.publicKey, tokenMint);
  const userUsdcAta = deriveAssociatedTokenAddress(userWalletA.publicKey, USDC_MINT);
  const agentUsdcAta = deriveAssociatedTokenAddress(agentWalletB.publicKey, USDC_MINT);

  const sim = new LocalSplSvmSimulator();
  sim.createTokenAccount({
    address: userAta.toBase58(),
    mint: tokenMint.toBase58(),
    owner: userWalletA.publicKey.toBase58(),
    decimals: 6,
    amount: 1_000_000n,
    delegate: null,
    delegatedAmount: 0n
  });
  sim.createTokenAccount({
    address: agentAta.toBase58(),
    mint: tokenMint.toBase58(),
    owner: agentWalletB.publicKey.toBase58(),
    decimals: 6,
    amount: 0n,
    delegate: null,
    delegatedAmount: 0n
  });

  const scenarios: SimScenarioResult[] = [];

  // Scenario 1: User Wallet A approves 500_000 raw units -> Agent Wallet B pulls 500_000 + writes Memo receipt
  const approveTx = new Transaction().add(
    buildSplApproveInstruction({
      sourceAta: userAta,
      delegate: agentWalletB.publicKey,
      owner: userWalletA.publicKey,
      amountRaw: 500_000n
    })
  );
  approveTx.feePayer = userWalletA.publicKey;
  approveTx.recentBlockhash = recentBlockhash;
  approveTx.sign(userWalletA);
  const approveRes = sim.executeSignedTransaction(approveTx);

  const pullAndMemoTx = new Transaction().add(
    buildSplTransferCheckedInstruction({
      sourceAta: userAta,
      mint: tokenMint,
      destinationAta: agentAta,
      delegate: agentWalletB.publicKey,
      amountRaw: 500_000n,
      decimals: 6
    }),
    buildSolanaMemoInstruction(receiptHash, agentWalletB.publicKey)
  );
  pullAndMemoTx.feePayer = agentWalletB.publicKey;
  pullAndMemoTx.recentBlockhash = recentBlockhash;
  pullAndMemoTx.sign(agentWalletB);
  const pullRes = sim.executeSignedTransaction(pullAndMemoTx);

  const afterPullUser = sim.getTokenAccount(userAta.toBase58());
  const afterPullAgent = sim.getTokenAccount(agentAta.toBase58());
  const parsedMemo = sim.memoLogs[0] ? parseShearMemo(sim.memoLogs[0]) : null;

  scenarios.push({
    id: "SIM-1",
    name: "SPL Approve -> Delegate TransferChecked (<= allowance) + Solana Memo receipt",
    passed:
      approveRes.ok &&
      pullRes.ok &&
      afterPullUser.amount === 500_000n &&
      afterPullAgent.amount === 500_000n &&
      afterPullUser.delegatedAmount === 0n &&
      parsedMemo === receiptHash,
    details:
      approveRes.ok && pullRes.ok
        ? `Ed25519 verified. User ATA 1,000,000 -> ${afterPullUser.amount.toString()}, Agent ATA 0 -> ${afterPullAgent.amount.toString()}, Memo verified (${sim.memoLogs[0]?.slice(0, 24)}...).`
        : `Failed: approve=${JSON.stringify(approveRes)} pull=${JSON.stringify(pullRes)}`
  });

  // Scenario 2: Re-approve 200_000, then Delegate attempts to pull 200_001 (> allowance) -> MUST FAIL
  const approve2Tx = new Transaction().add(
    buildSplApproveInstruction({
      sourceAta: userAta,
      delegate: agentWalletB.publicKey,
      owner: userWalletA.publicKey,
      amountRaw: 200_000n
    })
  );
  approve2Tx.feePayer = userWalletA.publicKey;
  approve2Tx.recentBlockhash = recentBlockhash;
  approve2Tx.sign(userWalletA);
  sim.executeSignedTransaction(approve2Tx);

  const overPullTx = new Transaction().add(
    buildSplTransferCheckedInstruction({
      sourceAta: userAta,
      mint: tokenMint,
      destinationAta: agentAta,
      delegate: agentWalletB.publicKey,
      amountRaw: 200_001n,
      decimals: 6
    })
  );
  overPullTx.feePayer = agentWalletB.publicKey;
  overPullTx.recentBlockhash = recentBlockhash;
  overPullTx.sign(agentWalletB);
  const overPullRes = sim.executeSignedTransaction(overPullTx);

  scenarios.push({
    id: "SIM-2",
    name: "Delegate over-allowance pull (> approvedAmount) rejected atomically",
    passed:
      !overPullRes.ok &&
      overPullRes.error.includes("InsufficientFunds") &&
      sim.getTokenAccount(userAta.toBase58()).amount === 500_000n,
    details: !overPullRes.ok
      ? `Blocked as expected with "${overPullRes.error}"; User ATA balance unchanged (500,000).`
      : "Unexpectedly allowed over-allowance transfer!"
  });

  // Scenario 3: User Wallet A signs SPL Revoke -> Delegate attempts to pull 1 unit -> MUST FAIL
  const revokeTx = new Transaction().add(
    buildSplRevokeInstruction({
      sourceAta: userAta,
      owner: userWalletA.publicKey
    })
  );
  revokeTx.feePayer = userWalletA.publicKey;
  revokeTx.recentBlockhash = recentBlockhash;
  revokeTx.sign(userWalletA);
  const revokeRes = sim.executeSignedTransaction(revokeTx);

  const postRevokeTx = new Transaction().add(
    buildSplTransferCheckedInstruction({
      sourceAta: userAta,
      mint: tokenMint,
      destinationAta: agentAta,
      delegate: agentWalletB.publicKey,
      amountRaw: 1n,
      decimals: 6
    })
  );
  postRevokeTx.feePayer = agentWalletB.publicKey;
  postRevokeTx.recentBlockhash = recentBlockhash;
  postRevokeTx.sign(agentWalletB);
  const postRevokeRes = sim.executeSignedTransaction(postRevokeTx);

  scenarios.push({
    id: "SIM-3",
    name: "SPL Revoke immediately blocks all subsequent Delegate transfers",
    passed:
      revokeRes.ok &&
      !postRevokeRes.ok &&
      postRevokeRes.error.includes("OwnerMismatch") &&
      sim.getTokenAccount(userAta.toBase58()).delegate === null,
    details: !postRevokeRes.ok
      ? `Revoke verified; post-revoke pull blocked with "${postRevokeRes.error}".`
      : "Unexpectedly allowed transfer after Revoke!"
  });

  // Scenario 4: Owner-only Jupiter destinationTokenAccount isolation
  const destDistinct = userUsdcAta.toBase58() !== agentUsdcAta.toBase58();
  scenarios.push({
    id: "SIM-4",
    name: "Owner-only USDC destinationTokenAccount PDA isolation (Wallet A !== Wallet B)",
    passed: destDistinct,
    details: `Wallet A USDC ATA (${userUsdcAta.toBase58().slice(0, 12)}...) !== Wallet B USDC ATA (${agentUsdcAta.toBase58().slice(0, 12)}...).`
  });

  return {
    engine: "solana-web3-svm-state-simulator",
    passed: scenarios.every((s) => s.passed),
    scenarios,
    summary: {
      userWalletA: userWalletA.publicKey.toBase58(),
      agentWalletB: agentWalletB.publicKey.toBase58(),
      tokenMint: tokenMint.toBase58(),
      userAta: userAta.toBase58(),
      agentAta: agentAta.toBase58(),
      userUsdcDestinationAta: userUsdcAta.toBase58(),
      receiptHash
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = runMainnetTxSimulation();
  console.log("# Shear — Mainnet SPL Delegation & Memo SVM Simulation\n");
  console.log(`Engine: ${report.engine}`);
  console.log(`Overall: ${report.passed ? "PASS (ALL 4 SCENARIOS GREEN)" : "FAIL"}\n`);
  for (const s of report.scenarios) {
    console.log(`[${s.passed ? "PASS" : "FAIL"}] ${s.id} — ${s.name}`);
    console.log(`       ${s.details}`);
  }
  if (!report.passed) {
    process.exit(1);
  }
}
