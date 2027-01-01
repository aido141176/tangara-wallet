import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse, connection } from "next/server";
import {
  AccountAuthenticator,
  Deserializer,
  MultiAgentTransaction,
  SimpleTransaction,
  SingleKeyAccount,
} from "@aptos-labs/ts-sdk";
import { SlhDsaSha2128sPrivateKey } from "@aptos-labs/ts-sdk/slh-dsa-sha2-128s";
import {
  aptos,
  errorMessage,
  faucetFund,
  fetchTgrBalance,
  formatTgr,
  generateSlhDsaAccount,
  hexToBytes,
  OCTAS_PER_TGR,
  type SponsorRequest,
  type SponsorResponse,
  type SponsorStage,
} from "@/lib/tangara";

// Note: the sponsor key is a SLH-DSA-SHA2-128s SingleKey account, matching the
// only transaction authenticator accepted by the Tangara node.

const SPONSOR_KEY_FILE = path.join(process.cwd(), ".data", "sponsor-key.txt");
const MIN_SPONSOR_BALANCE = 10n * OCTAS_PER_TGR;
const SPONSOR_REFILL_TGR = 50;

let sponsorAccountPromise: Promise<SingleKeyAccount> | null = null;
let fundingPromise: Promise<void> | null = null;

function buildSponsorAccount(privateKey: string): SingleKeyAccount {
  return new SingleKeyAccount({
    privateKey: new SlhDsaSha2128sPrivateKey(privateKey.trim()),
  });
}

async function loadSponsorAccount(): Promise<SingleKeyAccount> {
  const envKey = process.env.TANGARA_SPONSOR_PRIVATE_KEY?.trim();
  if (envKey) return buildSponsorAccount(envKey);

  try {
    const stored = (await fs.readFile(SPONSOR_KEY_FILE, "utf8")).trim();
    if (stored) return buildSponsorAccount(stored);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const generated = generateSlhDsaAccount();
  await fs.mkdir(path.dirname(SPONSOR_KEY_FILE), { recursive: true });
  await fs.writeFile(SPONSOR_KEY_FILE, generated.privateKey, { mode: 0o600 });
  return generated.account;
}

function getSponsorAccount(): Promise<SingleKeyAccount> {
  if (!sponsorAccountPromise) {
    sponsorAccountPromise = loadSponsorAccount().catch((error) => {
      sponsorAccountPromise = null;
      throw error;
    });
  }
  return sponsorAccountPromise;
}

async function ensureSponsorFunded(sponsor: SingleKeyAccount): Promise<void> {
  const address = sponsor.accountAddress.toString();
  const balance = await fetchTgrBalance(address);
  if (balance >= MIN_SPONSOR_BALANCE) return;

  if (!fundingPromise) {
    fundingPromise = (async () => {
      try {
        // Refill more aggressively when the sponsor is nearly empty.
        const latest = await fetchTgrBalance(address);
        if (latest < MIN_SPONSOR_BALANCE) {
          await faucetFund(address, SPONSOR_REFILL_TGR);
        }
      } finally {
        fundingPromise = null;
      }
    })();
  }
  await fundingPromise;
}

interface ExtractedError {
  error: string;
  vmErrorCode: number | null;
  vmStatusName: string | null;
}

function extractNodeError(error: unknown): ExtractedError {
  const raw = errorMessage(error);
  let message = raw;
  let vmErrorCode: number | null = null;
  let vmStatusName: string | null = null;

  const marker = "failed with:";
  const idx = raw.indexOf(marker);
  if (idx !== -1) {
    const jsonPart = raw.slice(idx + marker.length).trim();
    try {
      const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
      if (typeof parsed.message === "string") message = parsed.message;
      if (typeof parsed.vm_error_code === "number") vmErrorCode = parsed.vm_error_code;
    } catch {
      // Keep raw message when the node error is not JSON.
    }
  }

  const codeMatch = /Code:\s*([A-Z0-9_]+)/.exec(message);
  if (codeMatch) vmStatusName = codeMatch[1];
  if (!vmStatusName) {
    const nameMatch = /\b([A-Z][A-Z0-9_]{4,})\b/.exec(message);
    if (nameMatch) vmStatusName = nameMatch[1];
  }

  return { error: message, vmErrorCode, vmStatusName };
}

function fail(
  stage: SponsorStage,
  error: string,
  status: number,
  extra: Partial<Extract<SponsorResponse, { ok: false }>> = {},
) {
  const body: SponsorResponse = { ok: false, stage, error, ...extra };
  return NextResponse.json(body, { status });
}

export async function GET() {
  // Sponsor info is runtime data (balance + persisted key), never prerender.
  await connection();
  try {
    const sponsor = await getSponsorAccount();
    const address = sponsor.accountAddress.toString();
    const balance = await fetchTgrBalance(address);
    return NextResponse.json({
      address,
      balance: balance.toString(),
      balanceTgr: formatTgr(balance, 4),
      funded: balance >= MIN_SPONSOR_BALANCE,
    });
  } catch (error) {
    return NextResponse.json(
      { error: errorMessage(error) },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  let stage: SponsorStage = "parse";
  try {
    let body: Partial<SponsorRequest>;
    try {
      body = (await request.json()) as Partial<SponsorRequest>;
    } catch {
      return fail("parse", "Invalid JSON body", 400);
    }

    const type = body.type;
    if (type !== "simple" && type !== "multiAgent") {
      return fail("parse", "`type` must be 'simple' or 'multiAgent'", 400);
    }
    if (typeof body.transaction !== "string" || typeof body.senderAuthenticator !== "string") {
      return fail("parse", "`transaction` and `senderAuthenticator` hex strings are required", 400);
    }

    let txBytes: Uint8Array;
    let senderAuthBytes: Uint8Array;
    let additionalAuthBytes: Uint8Array[] = [];
    try {
      txBytes = hexToBytes(body.transaction);
      senderAuthBytes = hexToBytes(body.senderAuthenticator);
      additionalAuthBytes = (body.additionalSignersAuthenticators ?? []).map((hex) =>
        hexToBytes(hex),
      );
    } catch (error) {
      return fail("parse", errorMessage(error), 400);
    }
    if (txBytes.length === 0 || txBytes.length > 512 * 1024) {
      return fail("parse", "Transaction payload size is out of bounds", 400);
    }

    let senderAuthenticator: AccountAuthenticator;
    try {
      senderAuthenticator = AccountAuthenticator.deserialize(new Deserializer(senderAuthBytes));
    } catch (error) {
      return fail("parse", `Could not deserialize sender authenticator: ${errorMessage(error)}`, 400);
    }

    let simpleTx: SimpleTransaction | null = null;
    let multiTx: MultiAgentTransaction | null = null;
    let additionalAuthenticators: AccountAuthenticator[] = [];
    try {
      const txDeserializer = new Deserializer(txBytes);
      if (type === "multiAgent") {
        multiTx = MultiAgentTransaction.deserialize(txDeserializer);
        if (!multiTx.feePayerAddress) {
          return fail("parse", "Transaction is not a sponsored (fee-payer) transaction", 400);
        }
        if (additionalAuthBytes.length !== multiTx.secondarySignerAddresses.length) {
          return fail(
            "parse",
            `Expected ${multiTx.secondarySignerAddresses.length} additional signer authenticator(s), received ${additionalAuthBytes.length}`,
            400,
          );
        }
        additionalAuthenticators = additionalAuthBytes.map((bytes) =>
          AccountAuthenticator.deserialize(new Deserializer(bytes)),
        );
      } else {
        simpleTx = SimpleTransaction.deserialize(txDeserializer);
        if (!simpleTx.feePayerAddress) {
          return fail("parse", "Transaction is not a sponsored (fee-payer) transaction", 400);
        }
      }
    } catch (error) {
      return fail("parse", `Could not deserialize transaction: ${errorMessage(error)}`, 400);
    }

    // --- Sponsor setup & auto-funding -------------------------------------
    stage = "fund";
    const sponsor = await getSponsorAccount();
    await ensureSponsorFunded(sponsor);

    // --- Co-sign as fee payer ---------------------------------------------
    stage = "sign";
    let pendingHash: string;
    try {
      if (type === "multiAgent" && multiTx) {
        // `signAsFeePayer` stamps the sponsor as the fee payer and signs the
        // fee-payer raw transaction.
        const feePayerAuthenticator = await aptos.transaction.signAsFeePayer({
          signer: sponsor,
          transaction: multiTx,
        });
        stage = "submit";
        const pending = await aptos.transaction.submit.multiAgent({
          transaction: multiTx,
          senderAuthenticator,
          additionalSignersAuthenticators: additionalAuthenticators,
          feePayerAuthenticator,
        });
        pendingHash = pending.hash;
      } else if (simpleTx) {
        const feePayerAuthenticator = await aptos.transaction.signAsFeePayer({
          signer: sponsor,
          transaction: simpleTx,
        });
        stage = "submit";
        const pending = await aptos.transaction.submit.simple({
          transaction: simpleTx,
          senderAuthenticator,
          feePayerAuthenticator,
        });
        pendingHash = pending.hash;
      } else {
        return fail("parse", "Unsupported transaction type", 400);
      }
    } catch (error) {
      const info = extractNodeError(error);
      return fail(stage, info.error, 422, {
        vmErrorCode: info.vmErrorCode,
        vmStatusName: info.vmStatusName,
      });
    }

    // --- Wait for execution ------------------------------------------------
    stage = "confirm";
    try {
      const executed = await aptos.waitForTransaction({
        transactionHash: pendingHash,
        options: { timeoutSecs: 30 },
      });
      const result = executed as unknown as {
        success?: boolean;
        vm_status?: string;
        gas_used?: string | number;
        version?: string | number;
      };
      const success = Boolean(result.success);
      return NextResponse.json({
        ok: true,
        hash: pendingHash,
        success,
        vmStatus: String(result.vm_status ?? ""),
        gasUsed: result.gas_used !== undefined ? String(result.gas_used) : undefined,
        version: result.version !== undefined ? String(result.version) : undefined,
        sender:
          multiTx?.rawTransaction.sender.toString() ??
          simpleTx?.rawTransaction.sender.toString(),
        feePayer: sponsor.accountAddress.toString(),
      } satisfies SponsorSuccessBody);
    } catch (error) {
      return fail("confirm", errorMessage(error), 504, { hash: pendingHash });
    }
  } catch (error) {
    return fail(stage, errorMessage(error), 500);
  }
}

type SponsorSuccessBody = Extract<SponsorResponse, { ok: true }>;
