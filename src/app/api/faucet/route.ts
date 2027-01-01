import { NextResponse } from "next/server";
import { errorMessage, faucetFund, isValidAddress } from "@/lib/tangara";

/**
 * Proxy to the local Tangara faucet so the browser never has to deal with
 * faucet CORS or confirmation polling. `POST { address, amountTgr }`.
 */
export async function POST(request: Request) {
  let body: { address?: unknown; amountTgr?: unknown };
  try {
    body = (await request.json()) as { address?: unknown; amountTgr?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const address = typeof body.address === "string" ? body.address.trim() : "";
  const amountTgr = Number(body.amountTgr);

  if (!address || !isValidAddress(address)) {
    return NextResponse.json({ ok: false, error: "A valid account address is required" }, { status: 400 });
  }
  if (!Number.isFinite(amountTgr) || amountTgr <= 0 || amountTgr > 100) {
    return NextResponse.json(
      { ok: false, error: "amountTgr must be a number between 0 and 100" },
      { status: 400 },
    );
  }

  try {
    const result = await faucetFund(address, amountTgr);
    return NextResponse.json({
      ok: true,
      hash: result.hash,
      success: result.success,
      vmStatus: result.vmStatus,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: errorMessage(error) },
      { status: 502 },
    );
  }
}
