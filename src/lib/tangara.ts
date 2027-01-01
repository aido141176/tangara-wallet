import {
  Account,
  AccountAddress,
  AccountAuthenticator,
  Aptos,
  AptosConfig,
  Network,
  SigningSchemeInput,
  SingleKeyAccount,
  type SimpleTransaction,
  type MultiAgentTransaction,
} from "@aptos-labs/ts-sdk";
import { SlhDsaSha2128sPrivateKey } from "@aptos-labs/ts-sdk/slh-dsa-sha2-128s";

// ---------------------------------------------------------------------------
// Network constants
// ---------------------------------------------------------------------------

export const FULLNODE_URL =
  process.env.NEXT_PUBLIC_FULLNODE_URL?.replace(/\/+$/, "") ||
  "http://localhost:8080/v1";
export const FAUCET_URL =
  process.env.NEXT_PUBLIC_FAUCET_URL?.replace(/\/+$/, "") ||
  "http://localhost:8081";

/** REST API base including the `/v1` prefix (trim any trailing slash). */
export const RPC_BASE = FULLNODE_URL.replace(/\/+$/, "");

export const PEPPER_URL = process.env.NEXT_PUBLIC_PEPPER_URL || undefined;
export const PROVER_URL = process.env.NEXT_PUBLIC_PROVER_URL || undefined;

/**
 * Local Tangara devnet uses chain id 4, which matches `Network.LOCAL`, while
 * the endpoints are overridden to point at the local node & faucet.
 */
export function createTangaraConfig(): AptosConfig {
  return new AptosConfig({
    network: Network.LOCAL,
    fullnode: FULLNODE_URL,
    faucet: FAUCET_URL,
    ...(PEPPER_URL ? { pepper: PEPPER_URL } : {}),
    ...(PROVER_URL ? { prover: PROVER_URL } : {}),
  });
}

export const tangaraConfig = createTangaraConfig();
export const aptos = new Aptos(tangaraConfig);

// ---------------------------------------------------------------------------
// TGR denomination
// ---------------------------------------------------------------------------

export const TGR_SYMBOL = "TGR";
export const TGR_DECIMALS = 8;
export const OCTAS_PER_TGR = 100_000_000n;
export const U64_MAX = 18_446_744_073_709_551_615n;

// ---------------------------------------------------------------------------
// Gas station (sponsor) constants
// ---------------------------------------------------------------------------

/**
 * SLH-DSA-SHA2-128s signatures are ~7.8 KB and carry a large intrinsic gas
 * charge (~1.0M gas units). The protocol computes an agent's spend as
 * `gas_unit_price * max_gas_units + transfer_amount`, so we keep the gas
 * budget as tight as safely possible.
 */
export const GAS_UNIT_PRICE = 100;
export const TX_MAX_GAS_AMOUNT = 1_100_000;
export const TX_GAS_BUDGET_OCTAS =
  BigInt(TX_MAX_GAS_AMOUNT) * BigInt(GAS_UNIT_PRICE);

// ---------------------------------------------------------------------------
// Module constants
// ---------------------------------------------------------------------------

export const AGENT_ACCOUNT_ADDRESS = "0x1";
export const AGENT_ACCOUNT_RESOURCE = "0x1::agent_account::AgentAccount";
export const AGENT_FUNCTIONS = {
  register: "0x1::agent_account::register_agent",
  update: "0x1::agent_account::update_agent_limits",
  revoke: "0x1::agent_account::revoke_agent",
} as const;
export const APT_TRANSFER_FUNCTION = "0x1::aptos_account::transfer";

export const AGENT_ERRORS: Record<number, { name: string; description: string }> = {
  1: { name: "EALREADY_REGISTERED", description: "An AgentAccount resource already exists at this agent address." },
  2: { name: "EAGENT_NOT_OWNED", description: "The connected wallet is not the registered owner of this agent." },
  3: { name: "EAGENT_REVOKED", description: "This agent has been revoked and can no longer submit transactions." },
  4: { name: "EUNSUPPORTED_TRANSACTION", description: "Agent accounts may only call supported direct APT transfer entry functions." },
  5: { name: "ETARGET_NOT_ALLOWED", description: "The target module address is not in the agent's allowlist." },
  6: { name: "EMAX_SPEND_PER_TX_EXCEEDED", description: "Transfer amount + gas budget exceeds the agent's max spend per transaction." },
  7: { name: "EDAILY_SPEND_LIMIT_EXCEEDED", description: "Transfer amount + gas budget exceeds the agent's remaining daily budget." },
};

export type TargetPresetId = "clob" | "lending";

export interface TargetPreset {
  id: TargetPresetId;
  module: string;
  label: string;
  blurb: string;
  /** Module address used by `allowed_targets` on-chain. */
  address: string;
}

/**
 * Both enshrined DeFi modules live at `0x1`. The protocol compares the
 * *module address* (`0x1`) against `allowed_targets`, so each preset resolves
 * to the same on-chain address.
 */
export const TARGET_PRESETS: TargetPreset[] = [
  {
    id: "clob",
    module: "0x1::enshrined_clob",
    label: "Enshrined CLOB",
    blurb: "Order-book trading module",
    address: AGENT_ACCOUNT_ADDRESS,
  },
  {
    id: "lending",
    module: "0x1::enshrined_lending",
    label: "Enshrined Lending",
    blurb: "Lending & borrowing market",
    address: AGENT_ACCOUNT_ADDRESS,
  },
];

// ---------------------------------------------------------------------------
// Byte / address utilities
// ---------------------------------------------------------------------------

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  let clean = hex.trim().replace(/^0x/i, "");
  if (clean.length % 2 !== 0) clean = `0${clean}`;
  if (/[^0-9a-fA-F]/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Returns the canonical short address (e.g. `0x1`, `0xabc…`). */
export function normalizeAddress(address: string): string {
  return AccountAddress.from(address.trim()).toString();
}

export function isValidAddress(address: string): boolean {
  try {
    normalizeAddress(address);
    return true;
  } catch {
    return false;
  }
}

export function shortAddress(address: string, lead = 6, tail = 4): string {
  if (address.length <= lead + tail + 2) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}

// ---------------------------------------------------------------------------
// Amount formatting / parsing
// ---------------------------------------------------------------------------

/** Formats octas as a TGR decimal string (truncating to `maxDecimals`). */
export function formatTgr(octas: bigint, maxDecimals = 8): string {
  const negative = octas < 0n;
  const abs = negative ? -octas : octas;
  const whole = abs / OCTAS_PER_TGR;
  const frac = (abs % OCTAS_PER_TGR).toString().padStart(TGR_DECIMALS, "0");
  const fracTrimmed = frac.slice(0, Math.max(0, Math.min(TGR_DECIMALS, maxDecimals))).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fracTrimmed ? `.${fracTrimmed}` : ""}`;
}

export function formatTgrLabel(octas: bigint, maxDecimals = 4): string {
  return `${formatTgr(octas, maxDecimals)} ${TGR_SYMBOL}`;
}

/** Compact TGR display helper (up to 4 decimals). */
export function octasToTgr(octas: bigint): string {
  return formatTgr(octas, 4);
}

/** Parses a human TGR string ("1.25") into octas. Throws on invalid input. */
export function parseTgrToOctas(input: string | number): bigint {
  const raw = typeof input === "number" ? String(input) : input.trim();
  if (!/^\d+(\.\d{1,8})?$/.test(raw)) {
    throw new Error("Enter a valid TGR amount (up to 8 decimal places)");
  }
  const [whole, frac = ""] = raw.split(".");
  const octas =
    BigInt(whole) * OCTAS_PER_TGR + BigInt((frac + "0".repeat(TGR_DECIMALS)).slice(0, TGR_DECIMALS));
  if (octas > U64_MAX) throw new Error("Amount exceeds u64 range");
  return octas;
}

export function toBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(Math.trunc(value));
  if (typeof value === "string") return BigInt(value);
  throw new Error(`Cannot convert ${typeof value} to bigint`);
}

// ---------------------------------------------------------------------------
// SLH-DSA-SHA2-128s account helpers (quantum-safe SingleKey accounts)
// ---------------------------------------------------------------------------

export interface GeneratedSlhAccount {
  account: SingleKeyAccount;
  address: string;
  publicKeyHex: string;
  privateKey: string;
}

export function generateSlhDsaAccount(): GeneratedSlhAccount {
  const account = Account.generate({
    scheme: SigningSchemeInput.SlhDsaSha2128s,
  }) as SingleKeyAccount;
  const privateKey = (account.privateKey as SlhDsaSha2128sPrivateKey).toAIP80String();
  return {
    account,
    address: account.accountAddress.toString(),
    publicKeyHex: account.publicKey.toString(),
    privateKey,
  };
}

export function restoreSlhDsaAccount(privateKey: string): SingleKeyAccount {
  return new SingleKeyAccount({
    privateKey: new SlhDsaSha2128sPrivateKey(privateKey.trim()),
  });
}

// ---------------------------------------------------------------------------
// Chain reads
// ---------------------------------------------------------------------------

export interface LedgerInfo {
  chainId: number;
  blockHeight: bigint;
  ledgerVersion: bigint;
  /** Ledger timestamp in unix seconds (node clock, not browser clock). */
  ledgerTimestampSecs: number;
  nodeRole: string;
  gitHash?: string;
}

export async function fetchLedgerInfo(): Promise<LedgerInfo> {
  const res = await fetch(RPC_BASE, { cache: "no-store" });
  if (!res.ok) throw new Error(`Node responded with HTTP ${res.status}`);
  const json = (await res.json()) as Record<string, unknown>;
  return {
    chainId: Number(json.chain_id ?? 0),
    blockHeight: BigInt(String(json.block_height ?? "0")),
    ledgerVersion: BigInt(String(json.ledger_version ?? "0")),
    ledgerTimestampSecs: Math.floor(Number(json.ledger_timestamp ?? "0") / 1_000_000),
    nodeRole: String(json.node_role ?? "unknown"),
    gitHash: typeof json.git_hash === "string" ? json.git_hash : undefined,
  };
}

/** Native TGR balance via `0x1::coin::balance<0x1::aptos_coin::AptosCoin>`. */
export async function fetchTgrBalance(address: string): Promise<bigint> {
  const [value] = await aptos.view({
    payload: {
      function: "0x1::coin::balance",
      typeArguments: ["0x1::aptos_coin::AptosCoin"],
      functionArguments: [normalizeAddress(address)],
    },
  });
  return toBigInt(value);
}

/** Hard supply cap via `0x1::aptos_coin::max_supply` (in octas). */
export async function fetchMaxTgrSupply(): Promise<bigint> {
  const [value] = await aptos.view({
    payload: {
      function: "0x1::aptos_coin::max_supply",
      functionArguments: [],
    },
  });
  return toBigInt(value);
}

export async function fetchTgrCirculatingSupply(): Promise<bigint | null> {
  try {
    const [value] = await aptos.view({
      payload: {
        function: "0x1::coin::supply",
        typeArguments: ["0x1::aptos_coin::AptosCoin"],
        functionArguments: [],
      },
    });
    // coin::supply returns Option<u128>, serialized as [{ vec: ["..."] }] or similar
    if (Array.isArray(value)) {
      const inner = (value[0] as { vec?: unknown[] } | undefined)?.vec?.[0];
      if (inner !== undefined) return toBigInt(inner);
    }
    if (value && typeof value === "object" && "vec" in value) {
      const inner = (value as { vec?: unknown[] }).vec?.[0];
      if (inner !== undefined) return toBigInt(inner);
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
      return toBigInt(value);
    }
    return null;
  } catch {
    return null;
  }
}

export interface AgentAccountResource {
  owner: string;
  maxSpendPerTx: bigint;
  dailySpendLimit: bigint;
  spentToday: bigint;
  lastResetTimestamp: bigint;
  allowedTargets: string[];
  isRevoked: boolean;
}

/** Fetches `0x1::agent_account::AgentAccount` stored at `address`, or null. */
export async function fetchAgentAccount(
  address: string,
): Promise<AgentAccountResource | null> {
  const addr = normalizeAddress(address);
  const res = await fetch(
    `${RPC_BASE}/accounts/${addr}/resource/${encodeURIComponent(AGENT_ACCOUNT_RESOURCE)}`,
    { cache: "no-store" },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed to read AgentAccount resource (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { data?: Record<string, unknown> };
  const data = json.data ?? {};
  return {
    owner: normalizeAddress(String(data.owner ?? "0x0")),
    maxSpendPerTx: toBigInt(String(data.max_spend_per_tx ?? "0")),
    dailySpendLimit: toBigInt(String(data.daily_spend_limit ?? "0")),
    spentToday: toBigInt(String(data.spent_today ?? "0")),
    lastResetTimestamp: toBigInt(String(data.last_reset_timestamp ?? "0")),
    allowedTargets: Array.isArray(data.allowed_targets)
      ? data.allowed_targets.map((a) => normalizeAddress(String(a)))
      : [],
    isRevoked: Boolean(data.is_revoked),
  };
}

// ---------------------------------------------------------------------------
// Faucet (server-side direct call + browser API wrapper)
// ---------------------------------------------------------------------------

export interface FaucetResult {
  ok: boolean;
  hash?: string;
  success?: boolean;
  vmStatus?: string;
  error?: string;
}

/** Calls the local faucet `POST /fund` and waits for the transaction. */
export async function faucetFund(
  address: string,
  amountTgr: number,
): Promise<{ hash: string; success: boolean; vmStatus: string }> {
  const octas = BigInt(Math.round(amountTgr)) * OCTAS_PER_TGR;
  if (octas <= 0n) throw new Error("Faucet amount must be positive");
  if (octas > U64_MAX) throw new Error("Faucet amount exceeds u64 range");
  const addr = normalizeAddress(address);

  const res = await fetch(`${FAUCET_URL}/fund`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address: addr, amount: Number(octas) }),
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }
  if (!res.ok) {
    const message =
      (json?.error as string | undefined) ??
      (json?.message as string | undefined) ??
      `Faucet error ${res.status}: ${text.slice(0, 200)}`;
    throw new Error(message);
  }
  const hashes = json?.txn_hashes;
  const hash = Array.isArray(hashes) ? String(hashes[0]) : null;
  if (!hash) throw new Error("Faucet did not return a transaction hash");

  const tx = await aptos.waitForTransaction({
    transactionHash: hash,
    options: { timeoutSecs: 30 },
  });
  const success = "success" in tx ? Boolean(tx.success) : false;
  const vmStatus = "vm_status" in tx ? String(tx.vm_status) : "unknown";
  if (!success) {
    throw new Error(`Faucet transaction failed: ${vmStatus}`);
  }
  return { hash, success, vmStatus };
}

/** Browser-side wrapper for our `/api/faucet` proxy route. */
export async function requestFaucet(
  address: string,
  amountTgr: number,
): Promise<FaucetResult> {
  try {
    const res = await fetch("/api/faucet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, amountTgr }),
    });
    const data = (await res.json().catch(() => null)) as FaucetResult | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error ?? `Faucet request failed (HTTP ${res.status})`,
      };
    }
    return data;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// ---------------------------------------------------------------------------
// Gas station (sponsor) API
// ---------------------------------------------------------------------------

export type SponsorTxType = "simple" | "multiAgent";

export interface SponsorRequest {
  type: SponsorTxType;
  /** Hex BCS of `SimpleTransaction` or `MultiAgentTransaction`. */
  transaction: string;
  /** Hex BCS of the sender's `AccountAuthenticator`. */
  senderAuthenticator: string;
  /** Hex BCS authenticators for secondary signers (multi-agent only). */
  additionalSignersAuthenticators?: string[];
}

export type SponsorStage = "parse" | "fund" | "sign" | "submit" | "confirm";

export interface SponsorSuccess {
  ok: true;
  hash: string;
  success: boolean;
  vmStatus: string;
  gasUsed?: string;
  version?: string;
  sender?: string;
  feePayer?: string;
}

export interface SponsorFailure {
  ok: false;
  stage: SponsorStage;
  error: string;
  hash?: string;
  vmErrorCode?: number | null;
  vmStatusName?: string | null;
}

export type SponsorResponse = SponsorSuccess | SponsorFailure;

export interface SponsorInfo {
  address: string;
  balance: string;
  balanceTgr: string;
  funded: boolean;
}

/** Serializes a locally-signed transaction for the `/api/sponsor` route. */
export function serializeForSponsor(args: {
  type: SponsorTxType;
  transaction: SimpleTransaction | MultiAgentTransaction;
  senderAuthenticator: AccountAuthenticator;
  additionalSignersAuthenticators?: AccountAuthenticator[];
}): SponsorRequest {
  return {
    type: args.type,
    transaction: bytesToHex(args.transaction.bcsToBytes()),
    senderAuthenticator: bytesToHex(args.senderAuthenticator.bcsToBytes()),
    additionalSignersAuthenticators: (args.additionalSignersAuthenticators ?? []).map(
      (auth) => bytesToHex(auth.bcsToBytes()),
    ),
  };
}

/** Posts a locally-signed transaction to the fee-payer gas station. */
export async function requestSponsor(
  body: SponsorRequest,
): Promise<SponsorResponse> {
  try {
    const res = await fetch("/api/sponsor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as SponsorResponse | null;
    if (!data) {
      return {
        ok: false,
        stage: "submit",
        error: `Gas station returned HTTP ${res.status} with no body`,
      };
    }
    return data;
  } catch (error) {
    return {
      ok: false,
      stage: "submit",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function fetchSponsorInfo(): Promise<SponsorInfo | null> {
  try {
    const res = await fetch("/api/sponsor", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as SponsorInfo;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Guardrail math (mirrors `0x1::agent_account::validate_agent_transaction`)
// ---------------------------------------------------------------------------

export interface SpendEvaluation {
  totalSpend: bigint;
  withinMaxPerTx: boolean;
  withinDailyLimit: boolean;
  remainingDaily: bigint;
  /** Expected error code if this transfer were submitted right now, or null. */
  expectedErrorCode: number | null;
}

export function evaluateAgentSpend(args: {
  resource: AgentAccountResource;
  amount: bigint;
  gasBudget?: bigint;
  isSupportedTransfer?: boolean;
  targetModuleAddress?: string;
}): SpendEvaluation {
  const gasBudget = args.gasBudget ?? TX_GAS_BUDGET_OCTAS;
  const totalSpend = args.amount + gasBudget;
  const remainingDaily =
    args.resource.spentToday >= args.resource.dailySpendLimit
      ? 0n
      : args.resource.dailySpendLimit - args.resource.spentToday;

  const withinMaxPerTx = totalSpend <= args.resource.maxSpendPerTx;
  const withinDailyLimit =
    args.resource.spentToday + totalSpend <= args.resource.dailySpendLimit;
  const target = normalizeAddress(args.targetModuleAddress ?? AGENT_ACCOUNT_ADDRESS);
  const supported = args.isSupportedTransfer ?? true;
  const targetAllowed = args.resource.allowedTargets.includes(target);

  let expectedErrorCode: number | null = null;
  if (args.resource.isRevoked) expectedErrorCode = 3;
  else if (!supported) expectedErrorCode = 4;
  else if (!targetAllowed) expectedErrorCode = 5;
  else if (!withinMaxPerTx) expectedErrorCode = 6;
  else if (!withinDailyLimit) expectedErrorCode = 7;

  return {
    totalSpend,
    withinMaxPerTx,
    withinDailyLimit,
    remainingDaily,
    expectedErrorCode,
  };
}

/**
 * Maps a node/VM error from a rejected agent transaction back to the
 * guardrail error that triggered it. The node collapses prologue aborts into
 * `UNEXPECTED_ERROR_FROM_KNOWN_MOVE_FUNCTION` (VM error 2015), so the
 * pre-computed expectation is used when the VM reports that wrapper.
 */
export function describeGuardrailRejection(args: {
  vmErrorCode?: number | null;
  vmStatusName?: string | null;
  error?: string;
  expectedErrorCode: number | null;
}): { title: string; codeName: string; explanation: string; isGuardrail: boolean } {
  const text = args.error ?? "";
  const isWrapper =
    args.vmErrorCode === 2015 ||
    Boolean(args.vmStatusName?.includes("UNEXPECTED_ERROR_FROM_KNOWN_MOVE_FUNCTION")) ||
    text.includes("UNEXPECTED_ERROR_FROM_KNOWN_MOVE_FUNCTION");

  if (args.expectedErrorCode && isWrapper) {
    const info = AGENT_ERRORS[args.expectedErrorCode];
    if (info) {
      return {
        title: "Blocked by protocol guardrail",
        codeName: info.name,
        explanation: `${info.description} The node rejected the transaction in the agent prologue before execution (VM error 2015 wraps the Move abort from 0x1::agent_account).`,
        isGuardrail: true,
      };
    }
  }
  return {
    title: "Transaction rejected",
    codeName: args.vmStatusName ?? "VM_ERROR",
    explanation: args.error ?? "The node rejected the transaction.",
    isGuardrail: Boolean(args.vmErrorCode === 2015),
  };
}

/** Extracts a readable error message from unknown thrown values. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
