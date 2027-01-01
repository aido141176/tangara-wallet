import {
  Boxes,
  Coins,
  Fuel,
  Landmark,
  Link2,
  ShieldCheck,
} from "lucide-react";
import { Header } from "@/components/Header";
import { WalletProvider } from "@/components/WalletProvider";
import { WalletConnect } from "@/components/WalletConnect";
import { AgentDashboard } from "@/components/AgentDashboard";
import { ActivityLog } from "@/components/ActivityLog";

const PROTOCOL_FACTS = [
  {
    icon: Landmark,
    title: "TGR hard cap",
    detail: "1,000,000,000 TGR enforced by 0x1::aptos_coin::max_supply",
    accent: "text-amber-300",
  },
  {
    icon: ShieldCheck,
    title: "SLH-DSA-SHA2-128s",
    detail: "Post-quantum SingleKey auth for owner, agent & sponsor",
    accent: "text-emerald-300",
  },
  {
    icon: Boxes,
    title: "On-chain agent guards",
    detail:
      "Per-tx cap, daily budget & target allowlist enforced in the prologue",
    accent: "text-violet-300",
  },
  {
    icon: Fuel,
    title: "Sponsored gas",
    detail:
      "Gas station co-signs as fee payer; users never need TGR for gas",
    accent: "text-cyan-300",
  },
  {
    icon: Coins,
    title: "Native TGR",
    detail: "AptosCoin with 8 decimals · faucet mints on demand",
    accent: "text-emerald-300",
  },
];

export default function Home() {
  return (
    <WalletProvider>
      <Header />
      <main className="relative mx-auto w-full max-w-[1400px] flex-1 px-4 pb-16 pt-7 sm:px-6 lg:px-8">
        {/* Intro */}
        <div className="mb-7 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="eyebrow">Localnet console</p>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">
              Quantum-safe wallet for{" "}
              <span className="bg-gradient-to-r from-emerald-300 via-teal-300 to-cyan-300 bg-clip-text text-transparent">
                autonomous AI agents
              </span>
            </h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-slate-400">
              Hold TGR, delegate scoped session keys to an AI agent, and watch
              the protocol enforce spending caps live. Every transaction is
              signed with SLH-DSA and paid for by the Tangara gas station.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] text-slate-400">
            <Link2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono text-[10px]">localhost:8080/v1</span>
            <span className="text-slate-700">·</span>
            <span className="font-mono text-[10px]">faucet :8081</span>
          </div>
        </div>

        {/* Main grid: wallet column + agent console */}
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div className="flex flex-col gap-6">
            <WalletConnect />

            {/* Protocol reference card */}
            <section className="glass-panel p-5">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
                  <Landmark className="h-4 w-4" />
                </span>
                <div>
                  <p className="eyebrow">Protocol</p>
                  <h2 className="text-sm font-semibold text-white">
                    Tangara localnet facts
                  </h2>
                </div>
              </div>
              <ul className="mt-4 space-y-3">
                {PROTOCOL_FACTS.map((fact) => {
                  const Icon = fact.icon;
                  return (
                    <li key={fact.title} className="flex items-start gap-2.5">
                      <Icon
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${fact.accent}`}
                      />
                      <div>
                        <p className="text-[12px] font-medium text-slate-200">
                          {fact.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                          {fact.detail}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5 font-mono text-[10px] leading-relaxed text-slate-500">
                <div>
                  <span className="text-slate-400">agent_account</span> ·
                  0x1::agent_account
                </div>
                <div>
                  <span className="text-slate-400">enshrined_clob</span> ·
                  0x1::enshrined_clob
                </div>
                <div>
                  <span className="text-slate-400">enshrined_lending</span> ·
                  0x1::enshrined_lending
                </div>
              </div>
            </section>
          </div>

          <div className="min-w-0">
            <AgentDashboard />
          </div>
        </div>

        {/* Audit trail */}
        <div className="mt-6">
          <ActivityLog />
        </div>

        <footer className="mt-8 flex flex-col items-center justify-between gap-2 border-t border-white/[0.06] pt-5 text-[11px] text-slate-600 sm:flex-row">
          <span>
            Tangara Web Wallet · local devnet · chain id 4 · TGR is the native
            gas & settlement asset
          </span>
          <span className="font-mono text-[10px]">
            SLH-DSA-SHA2-128s · gas station sponsored · protocol guardrails
          </span>
        </footer>
      </main>
    </WalletProvider>
  );
}
