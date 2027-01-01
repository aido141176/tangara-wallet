"use client";

import { ShieldCheck } from "lucide-react";
import { useWallet } from "./WalletProvider";

export function Header() {
  const { ledger, networkOnline } = useWallet();

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#05070c]/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-300 via-teal-400 to-cyan-500 shadow-[0_0_28px_-6px_rgba(45,212,191,0.8)]">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 text-slate-950"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7L12 2.5Z" />
              <path d="M8.5 9h7M12 9v6.5" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold tracking-[0.3em] text-white">
                TANGARA
              </span>
              <span className="rounded-md border border-emerald-400/20 bg-emerald-400/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-emerald-300">
                Localnet
              </span>
            </div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">
              Quantum-safe agent wallet
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/[0.07] px-3 py-1.5 text-[11px] font-medium text-emerald-200 md:flex">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>SLH-DSA · Quantum-safe</span>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] text-slate-300">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                networkOnline
                  ? "bg-emerald-400 shadow-[0_0_8px_2px_rgba(52,211,153,0.55)]"
                  : "bg-rose-500"
              }`}
            />
            {networkOnline && ledger ? (
              <>
                <span className="font-mono text-slate-200">
                  #{Number(ledger.blockHeight).toLocaleString("en-US")}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400">Chain {ledger.chainId}</span>
              </>
            ) : (
              <span className="text-slate-400">Node offline</span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
