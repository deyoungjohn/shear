import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { SOLANA_MEMO_PROGRAM_ID, formatShearMemo } from "./memo.js";

export const TOKEN_PROGRAM_ID_STR = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ASSOCIATED_TOKEN_PROGRAM_ID_STR = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export const TOKEN_PROGRAM_ID = new PublicKey(TOKEN_PROGRAM_ID_STR);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID_STR);

/**
 * Standard SPL Token Program v1 instruction discriminators (opcodes).
 * Reference: spl-token instruction.rs
 */
export const SPL_TOKEN_INSTRUCTION = {
  APPROVE: 4,
  REVOKE: 5,
  TRANSFER_CHECKED: 12
} as const;

const U64_MAX = (1n << 64n) - 1n;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function toPublicKey(input: PublicKey | string): PublicKey {
  return input instanceof PublicKey ? input : new PublicKey(input.trim());
}

function encodeU64LE(amount: bigint | number | string): Buffer {
  const value = typeof amount === "bigint" ? amount : BigInt(amount);
  if (value < 0n || value > U64_MAX) {
    throw new RangeError(`SPL Token amount must be a valid u64 (0..2^64-1), received ${value.toString()}`);
  }
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

/**
 * Deterministically derives the canonical SPL Associated Token Account (ATA) PDA
 * for `(owner, mint)` under the standard SPL Token Program.
 */
export function deriveAssociatedTokenAddress(
  owner: PublicKey | string,
  mint: PublicKey | string
): PublicKey {
  const ownerPk = toPublicKey(owner);
  const mintPk = toPublicKey(mint);
  const [ata] = PublicKey.findProgramAddressSync(
    [ownerPk.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mintPk.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return ata;
}

export interface SplApproveParams {
  sourceAta: PublicKey | string;
  delegate: PublicKey | string;
  owner: PublicKey | string;
  amountRaw: bigint | number | string;
}

/**
 * Builds an SPL Token `Approve` instruction (opcode 4).
 * Grants `delegate` (Shear Agent Wallet B) a capped allowance (`amountRaw`) on `sourceAta`
 * while `owner` (User Wallet A) retains full custody of the tokens.
 */
export function buildSplApproveInstruction(params: SplApproveParams): TransactionInstruction {
  const data = Buffer.concat([
    Buffer.from([SPL_TOKEN_INSTRUCTION.APPROVE]),
    encodeU64LE(params.amountRaw)
  ]);

  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: toPublicKey(params.sourceAta), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(params.delegate), isSigner: false, isWritable: false },
      { pubkey: toPublicKey(params.owner), isSigner: true, isWritable: false }
    ],
    data
  });
}

export interface SplRevokeParams {
  sourceAta: PublicKey | string;
  owner: PublicKey | string;
}

/**
 * Builds an SPL Token `Revoke` instruction (opcode 5).
 * Immediately revokes any delegate allowance on `sourceAta`.
 */
export function buildSplRevokeInstruction(params: SplRevokeParams): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: toPublicKey(params.sourceAta), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(params.owner), isSigner: true, isWritable: false }
    ],
    data: Buffer.from([SPL_TOKEN_INSTRUCTION.REVOKE])
  });
}

export interface SplTransferCheckedParams {
  sourceAta: PublicKey | string;
  mint: PublicKey | string;
  destinationAta: PublicKey | string;
  delegate: PublicKey | string;
  amountRaw: bigint | number | string;
  decimals: number;
}

/**
 * Builds an SPL Token `TransferChecked` instruction (opcode 12).
 * Signed by `delegate` (Shear Agent Wallet B) to pull `<= approvedAmount` tokens from
 * User Wallet A's `sourceAta` into `destinationAta` for Jupiter exit routing.
 */
export function buildSplTransferCheckedInstruction(
  params: SplTransferCheckedParams
): TransactionInstruction {
  if (!Number.isInteger(params.decimals) || params.decimals < 0 || params.decimals > 255) {
    throw new RangeError(`SPL Token decimals must be an integer in [0, 255], received ${params.decimals}`);
  }

  const data = Buffer.concat([
    Buffer.from([SPL_TOKEN_INSTRUCTION.TRANSFER_CHECKED]),
    encodeU64LE(params.amountRaw),
    Buffer.from([params.decimals])
  ]);

  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: toPublicKey(params.sourceAta), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(params.mint), isSigner: false, isWritable: false },
      { pubkey: toPublicKey(params.destinationAta), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(params.delegate), isSigner: true, isWritable: false }
    ],
    data
  });
}

/**
 * Builds a Solana Memo v2 instruction containing `shear:v1:<64-char-sha256>`.
 */
export function buildSolanaMemoInstruction(
  receiptHash: string,
  signer?: PublicKey | string
): TransactionInstruction {
  const memoText = formatShearMemo(receiptHash);
  return new TransactionInstruction({
    programId: new PublicKey(SOLANA_MEMO_PROGRAM_ID),
    keys: signer
      ? [{ pubkey: toPublicKey(signer), isSigner: true, isWritable: false }]
      : [],
    data: Buffer.from(memoText, "utf8")
  });
}

function decodeBase58(input: string): Uint8Array {
  const bytes: number[] = [0];
  for (const char of input) {
    const val = BASE58_ALPHABET.indexOf(char);
    if (val < 0) {
      throw new Error(`Invalid base58 character "${char}"`);
    }
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      const current = (bytes[j] ?? 0) * 58 + carry;
      bytes[j] = current & 0xff;
      carry = current >> 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (const char of input) {
    if (char === "1") leadingZeros += 1;
    else break;
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leadingZeros + i] = bytes[bytes.length - 1 - i] ?? 0;
  }
  return out;
}

/**
 * Parses a Solana 64-byte secret key from any standard format:
 * - JSON byte array (`[12, 34, ...]` from `solana-keygen`)
 * - Base58 string (Phantom / Solflare private key export — recommended)
 * - Base64 string (64-byte raw secret key)
 */
export function parseSolanaPrivateKey(raw: string): Uint8Array {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Empty private key.");
  }

  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 64) {
      throw new Error("JSON private key must be a 64-byte integer array.");
    }
    return Uint8Array.from(parsed.map((n) => Number(n)));
  }

  if (/^[1-9A-HJ-NP-Za-km-z]+$/.test(trimmed)) {
    const decoded = decodeBase58(trimmed);
    if (decoded.length === 64) {
      return decoded;
    }
  }

  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 64) {
    return new Uint8Array(b64);
  }

  throw new Error(
    "Unsupported Solana private key format. Expected a 64-byte Base58 string, JSON byte array, or Base64 string."
  );
}

/**
 * Safely derives ONLY the base58 public key from a Solana private key string.
 * Returns null if the input is empty or invalid.
 */
export function derivePublicKeyFromPrivateKey(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  try {
    const kp = Keypair.fromSecretKey(parseSolanaPrivateKey(trimmed));
    return kp.publicKey.toBase58();
  } catch {
    return null;
  }
}
