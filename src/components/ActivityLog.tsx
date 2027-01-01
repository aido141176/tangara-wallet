"use client";

import {
  Activity,
  CheckCircle2,
  Info,
  ShieldAlert,
  Terminal,
  XCircle,
} from "lucide-react";
import { useWallet, type ActivityLogEntry } from "./WalletProvider";
import { CopyButton } from "./CopyButton";
import { shortAddress } from "@/lib/tangara";

const STATUS_STYLES: Record<
  ActivityLogEntry["status"],
  { icon: typeof CheckCircle2; iconClass: string; dot: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: "text-emerald-400",
    dot: "bg-emerald-400",
  },
  rejected: {
    icon: ShieldAlert,
    iconClass: "text-rose-400",
    dot: "bg-rose-400",
  },
  error: {
    icon: XCircle,
    iconClass: "text-rose-400",
    dot: "bg-rose-400",
  },
  info: {
    icon: Info,
    iconClass: "text-cyan-300",
    dot: "bg-cyan-300",
  },
};

const CATEGORY_STYLES: Record<ActivityLogEntry["category"], string> = {
  wallet: "border-cyan-400/20 bg-cyan-400/[0.08] text-cyan-200",
  agent: "border-violet-400/20 bg-violet-400/[0.08] text-violet-200",
  guardrail: "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200",
  trade: "border-amber-400/20 bg-amber-400/[0.08] text-amber-100",
};

function formatTime(time: number): string {
  return new Date(time).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ActivityLog() {
  const { logs } = useWallet();

  return (
    <section className="glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300">
            <Activity className="h-4 w-4" />
          </span>
          <div>
            <p className="eyebrow">Audit trail</p>
            <h2 className="text-sm font-semibold text-white">Activity Log</h2>
          </div>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
          {logs.length} event{logs.length === 1 ? "" : "s"}
        </span>
      </div>

      {logs.length === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.08] bg-black/20 px-4 py-10 text-center">
          <Terminal className="h-5 w-5 text-slate-600" />
          <p className="text-sm text-slate-400">No activity yet</p>
          <p className="max-w-sm text-xs leading-relaxed text-slate-600">
            Create a wallet, register an agent session and run a simulated trade.
            Every signature, faucet mint and guardrail decision will appear here.
          </p>
        </div>
      ) : (
        <ol className="mt-4 max-h-[380px] space-y-2 overflow-y-auto pr-1">
          {logs.map((entry) => {
            const style = STATUS_STYLES[entry.status];
            const Icon = style.icon;
            return (
              <li
                key={entry.id}
                className="group flex items-start gap-3 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5 transition hover:border-white/[0.12] hover:bg-black/40"
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-slate-100">
                      {entry.title}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] ${CATEGORY_STYLES[entry.category]}`}
                    >
                      {entry.category}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-600">
                      {formatTime(entry.time)}
                    </span>
                  </div>
                  {entry.detail && (
                    <p className="mt-1 break-words text-[11px] leading-relaxed text-slate-400">
                      {entry.detail}
                    </p>
                  )}
                  {entry.hash && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span
                        className="truncate font-mono text-[10px] text-slate-500"
                        title={entry.hash}
                      >
                        tx {shortAddress(entry.hash, 12, 10)}
                      </span>
                      <CopyButton
                        text={entry.hash}
                        label="Copy transaction hash"
                        className="p-1"
                        iconClassName="h-3 w-3"
                      />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
