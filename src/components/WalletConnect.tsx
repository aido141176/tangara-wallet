"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  CircleAlert,
  Coins,
  Fingerprint,
  Fuel,
  Info,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { useWallet } from "./WalletProvider";
import { CopyButton } from "./CopyButton";
import { formatTgr, TGR_SYMBOL } from "@/lib/tangara";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

function formatInteger(value: bigint): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function WalletConnect() {
  const {
    wallet,
    restoring,
    busy,
    balance,
    balanceLoading,
    maxSupply,
    circulatingSupply,
    error,
    info,
    clearMessages,
    createDevAccount,
    startGoogleLogin,
    disconnect,
    faucet,
    refreshBalance,
  } = useWallet();
  const [faucetPending, setFaucetPending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!error && !info) return;
    // Keep transient messages visible long enough to read.
    const timer = setTimeout(() => clearMessages(), 9000);
    return () => clearTimeout(timer);
  }, [error, info, clearMessages]);

  const handleFaucet = async () => {
    setFaucetPending(true);
    try {
      await faucet(5);
    } finally {
      setFaucetPending(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshBalance();
    } finally {
      setRefreshing(false);
    }
  };

  const isConnecting = busy === "dev" || busy === "keyless";

  return (
    <section className="glass-panel p-5 sm:p-6">
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />

      <div className="relative flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-400/10 text-cyan-300">
            <Wallet className="h-4 w-4" />
          </span>
          <div>
            <p className="eyebrow">Wallet</p>
            <h2 className="text-sm font-semibold text-white">Tangara Passport</h2>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${
            wallet
              ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
              : "border-white/10 bg-white/[0.04] text-slate-400"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wallet ? "bg-emerald-400" : "bg-slate-500"
            }`}
          />
          {wallet ? "Connected" : "Disconnected"}
        </span>
      </div>

      {/* Quantum-safe badge (always visible) */}
      <div className="relative mt-4 flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-gradient-to-r from-emerald-400/[0.09] via-teal-400/[0.05] to-transparent px-3 py-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-200">
          Quantum-Safe (SLH-DSA / Keyless)
        </span>
      </div>

      {/* Messages */}
      {(error || info) && (
        <div
          role="status"
          className={`relative mt-4 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
            error
              ? "border-rose-400/25 bg-rose-500/10 text-rose-200"
              : "border-cyan-400/20 bg-cyan-400/[0.07] text-cyan-100"
          }`}
        >
          {error ? (
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
          ) : (
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
          )}
          <span className="break-words">{error ?? info}</span>
        </div>
      )}

      {restoring ? (
        <div className="relative mt-6 flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
          <LoaderCircle className="h-4 w-4 animate-spin text-emerald-400" />
          Restoring wallet session…
        </div>
      ) : !wallet ? (
        <div className="relative mt-5">
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-white">
            Quantum-safe custody for the{" "}
            <span className="bg-gradient-to-r from-emerald-300 to-cyan-300 bg-clip-text text-transparent">
              agent economy
            </span>
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
            Sign in with Google Keyless or spin up a local post-quantum
            SLH-DSA account in one click. Transactions are gasless — the
            Tangara gas station covers fees.
          </p>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              onClick={startGoogleLogin}
              disabled={isConnecting}
              className="flex w-full items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-medium text-slate-100 transition hover:border-white/20 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy === "keyless" ? (
                <LoaderCircle className="h-4 w-4 animate-spin text-emerald-400" />
              ) : (
                <GoogleIcon />
              )}
              {busy === "keyless"
                ? "Deriving Keyless account…"
                : "Continue with Google"}
            </button>
            <div className="flex items-center justify-center gap-2 text-[10px] uppercase tracking-[0.16em] text-slate-500">
              <Sparkles className="h-3 w-3 text-violet-400" />
              Keyless · OIDC + ZK proof · no seed phrase
            </div>

            <div className="flex items-center gap-3 py-1">
              <span className="h-px flex-1 bg-white/[0.07]" />
              <span className="text-[10px] uppercase tracking-[0.2em] text-slate-600">
                or
              </span>
              <span className="h-px flex-1 bg-white/[0.07]" />
            </div>

            <button
              type="button"
              onClick={createDevAccount}
              disabled={isConnecting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 shadow-[0_10px_30px_-12px_rgba(45,212,191,0.85)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {busy === "dev" ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Generating SLH-DSA keypair…
                </>
              ) : (
                <>
                  <Zap className="h-4 w-4" />
                  Quick Local Dev Account
                </>
              )}
            </button>
            <p className="px-1 text-center text-[11px] leading-relaxed text-slate-500">
              SLH-DSA-SHA2-128s keypair · auto-mints{" "}
              <span className="text-slate-300">10 TGR</span> from the local faucet
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                <span className="text-slate-200">Post-quantum auth</span> ·
                SLH-DSA SingleKey or Keyless
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Fuel className="h-3.5 w-3.5 text-cyan-300" />
              <span>
                <span className="text-slate-200">Gasless UX</span> · sponsored
                fee payer covers network gas
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Coins className="h-3.5 w-3.5 text-amber-300" />
              <span>
                <span className="text-slate-200">Native TGR</span> · 8 decimals ·
                faucet on demand
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative mt-5 space-y-4">
          {/* Identity */}
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500/30 to-cyan-500/20 ring-1 ring-white/10">
              <Fingerprint className="h-5 w-5 text-cyan-200" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold text-white">
                  {wallet.label}
                </span>
                <span
                  className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] ${
                    wallet.kind === "local"
                      ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                      : "border-violet-400/25 bg-violet-400/10 text-violet-200"
                  }`}
                >
                  {wallet.kind === "local" ? "SLH-DSA" : "Keyless"}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">
                {wallet.kind === "keyless" && wallet.email
                  ? wallet.email
                  : wallet.kind === "local"
                    ? "Ephemeral SLH-DSA-SHA2-128s SingleKey"
                    : "Google Keyless account"}
              </p>
            </div>
          </div>

          {/* Address */}
          <div className="rounded-xl border border-white/[0.07] bg-black/30 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow">Account address</span>
              <CopyButton text={wallet.address} label="Copy address" />
            </div>
            <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-slate-300">
              {wallet.address}
            </p>
          </div>

          {/* Balance */}
          <div className="rounded-xl border border-white/[0.07] bg-gradient-to-br from-white/[0.04] to-transparent px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="eyebrow">TGR balance</span>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                title="Refresh balance"
                aria-label="Refresh balance"
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-slate-400 transition hover:border-white/20 hover:text-slate-100 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    refreshing || balanceLoading ? "animate-spin" : ""
                  }`}
                />
              </button>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className="font-mono text-[28px] font-semibold leading-none tracking-tight text-white"
                title={
                  balance !== null ? `${formatTgr(balance, 8)} ${TGR_SYMBOL}` : undefined
                }
              >
                {balance === null ? "—" : formatTgr(balance, 4)}
              </span>
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
                {TGR_SYMBOL}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
              <span className="h-1 w-1 rounded-full bg-emerald-400" />
              Live · native AptosCoin · 8 decimals
            </div>
          </div>

          {/* Actions */}
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              onClick={handleFaucet}
              disabled={faucetPending}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/15 px-4 py-2.5 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-400/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {faucetPending ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {faucetPending ? "Minting…" : "Faucet (+5 TGR)"}
            </button>
            <button
              type="button"
              onClick={disconnect}
              title="Disconnect wallet"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs font-medium text-slate-400 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>

          {wallet.kind === "keyless" && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-amber-100/90">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>
                This local devnet enforces SLH-DSA SingleKey transaction auth.
                A Keyless session can hold funds, but on-chain agent actions
                need a SLH-DSA dev account.
              </span>
            </div>
          )}

          {/* Supply facts */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <ArrowDownToLine className="h-3 w-3 text-slate-500" />
                <span className="eyebrow">Hard cap</span>
              </div>
              <p className="mt-1 font-mono text-[13px] text-slate-200">
                {maxSupply !== null
                  ? `${formatInteger(maxSupply / 100_000_000n)} TGR`
                  : "—"}
              </p>
              <p className="text-[10px] text-slate-500">
                0x1::aptos_coin::max_supply
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <Coins className="h-3 w-3 text-slate-500" />
                <span className="eyebrow">Circulating</span>
              </div>
              <p className="mt-1 font-mono text-[13px] text-slate-200">
                {circulatingSupply !== null
                  ? `${formatInteger(circulatingSupply / 100_000_000n)} TGR`
                  : "—"}
              </p>
              <p className="text-[10px] text-slate-500">Native asset supply</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
