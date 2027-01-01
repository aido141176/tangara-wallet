"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { SingleKeyAccount } from "@aptos-labs/ts-sdk";
import {
  Ban,
  Bot,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Coins,
  Fuel,
  Gauge,
  Info,
  KeyRound,
  LoaderCircle,
  OctagonAlert,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { useWallet } from "./WalletProvider";
import { CopyButton } from "./CopyButton";
import {
  AGENT_ACCOUNT_ADDRESS,
  AGENT_ERRORS,
  AGENT_FUNCTIONS,
  APT_TRANSFER_FUNCTION,
  GAS_UNIT_PRICE,
  OCTAS_PER_TGR,
  TARGET_PRESETS,
  TGR_SYMBOL,
  TX_GAS_BUDGET_OCTAS,
  TX_MAX_GAS_AMOUNT,
  U64_MAX,
  aptos,
  bytesToHex,
  describeGuardrailRejection,
  errorMessage,
  evaluateAgentSpend,
  fetchAgentAccount,
  fetchSponsorInfo,
  fetchTgrBalance,
  formatTgr,
  formatTgrLabel,
  generateSlhDsaAccount,
  isValidAddress,
  normalizeAddress,
  parseTgrToOctas,
  requestFaucet,
  requestSponsor,
  restoreSlhDsaAccount,
  serializeForSponsor,
  shortAddress,
  type AgentAccountResource,
  type SponsorInfo,
  type TargetPresetId,
} from "@/lib/tangara";

const AGENT_STORAGE_KEY = "tangara.agent.session.v1";
const DAILY_WINDOW_SECS = 86_400;

interface AgentSession {
  address: string;
  publicKeyHex: string;
  privateKey: string;
  account: SingleKeyAccount;
}

type TradeOutcome =
  | { phase: "pending"; message: string }
  | {
      phase: "success";
      hash: string;
      gasUsed?: string;
      amount: bigint;
      recipient: string;
      totalSpend: bigint;
    }
  | {
      phase: "rejected";
      title: string;
      codeName: string;
      message: string;
      rawError: string;
      vmErrorCode: number | null;
      vmStatusName: string | null;
      isGuardrail: boolean;
      amount: bigint;
      recipient: string;
      totalSpend: bigint;
    }
  | { phase: "error"; message: string };

type Tone = "emerald" | "rose" | "amber" | "cyan" | "violet" | "slate";

const PILL_TONES: Record<Tone, string> = {
  emerald: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  rose: "border-rose-400/25 bg-rose-400/10 text-rose-300",
  amber: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  cyan: "border-cyan-400/25 bg-cyan-400/10 text-cyan-200",
  violet: "border-violet-400/25 bg-violet-400/10 text-violet-200",
  slate: "border-white/10 bg-white/[0.04] text-slate-400",
};

function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] ${PILL_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 font-mono text-[15px] font-medium leading-tight text-slate-100">
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p>}
    </div>
  );
}

function PendingLine({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.06] px-3 py-2.5 text-xs text-cyan-100">
      <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-300" />
      <span>{text}</span>
    </div>
  );
}

function randomRecipient(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${bytesToHex(bytes)}`;
}

function tryParseTgr(value: string): bigint | null {
  try {
    return parseTgrToOctas(value);
  } catch {
    return null;
  }
}

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${s}s`;
}

function OutcomeBox({ outcome }: { outcome: TradeOutcome }) {
  if (outcome.phase === "pending") {
    return <PendingLine text={outcome.message} />;
  }
  if (outcome.phase === "error") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.07] px-3 py-2.5 text-xs leading-relaxed text-rose-200">
        <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
        <span className="break-words">{outcome.message}</span>
      </div>
    );
  }
  if (outcome.phase === "success") {
    return (
      <div className="space-y-2.5 rounded-xl border border-emerald-400/30 bg-emerald-400/[0.06] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-200">
              Executed on-chain
            </span>
          </div>
          <Pill tone="emerald">Success</Pill>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-300">
          Agent transfer of{" "}
          <span className="font-mono text-slate-100">
            {formatTgrLabel(outcome.amount, 4)}
          </span>{" "}
          to{" "}
          <span className="font-mono text-slate-300">
            {shortAddress(outcome.recipient)}
          </span>{" "}
          passed every guardrail and was paid for by the gas station.
        </p>
        <div className="space-y-1 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-2 text-[10px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Transfer amount</span>
            <span className="font-mono text-slate-200">
              {formatTgrLabel(outcome.amount, 4)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Gas budget counted</span>
            <span className="font-mono text-slate-200">
              +{formatTgrLabel(TX_GAS_BUDGET_OCTAS, 4)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1">
            <span className="text-slate-400">spent_today +=</span>
            <span className="font-mono font-medium text-emerald-200">
              {formatTgrLabel(outcome.totalSpend, 4)}
            </span>
          </div>
        </div>
        {outcome.gasUsed && (
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
            <span>Gas used (paid by sponsor)</span>
            <span className="font-mono text-slate-400">
              {Number(outcome.gasUsed).toLocaleString("en-US")} units
            </span>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <span
            className="truncate font-mono text-[10px] text-slate-500"
            title={outcome.hash}
          >
            tx {shortAddress(outcome.hash, 12, 10)}
          </span>
          <CopyButton
            text={outcome.hash}
            label="Copy transaction hash"
            className="p-1"
            iconClassName="h-3 w-3"
          />
        </div>
      </div>
    );
  }
  // rejected
  return (
    <div className="space-y-2.5 rounded-xl border border-rose-400/30 bg-rose-500/[0.07] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-rose-400" />
          <span className="text-xs font-semibold text-rose-200">
            {outcome.title}
          </span>
        </div>
        <span className="rounded-md border border-rose-400/30 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-200">
          {outcome.codeName}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-rose-100/80">
        {outcome.message}
      </p>
      <div className="space-y-1 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-2 text-[10px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">Attempted transfer</span>
          <span className="font-mono text-slate-200">
            {formatTgrLabel(outcome.amount, 4)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">Protocol total spend</span>
          <span className="font-mono text-slate-200">
            {formatTgrLabel(outcome.totalSpend, 4)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">VM response</span>
          <span className="font-mono text-slate-300">
            {outcome.vmErrorCode !== null
              ? `VM ${outcome.vmErrorCode}`
              : outcome.vmStatusName ?? "aborted"}
          </span>
        </div>
      </div>
      {outcome.isGuardrail && (
        <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-slate-400">
          <Info className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
          Rejected in the agent prologue before execution. No tokens moved and
          spent_today is unchanged.
        </p>
      )}
      <details className="group">
        <summary className="cursor-pointer select-none text-[10px] text-slate-500 hover:text-slate-300">
          Raw node error
        </summary>
        <p className="mt-1 break-all rounded-lg border border-white/[0.06] bg-black/40 px-2 py-1.5 font-mono text-[10px] leading-relaxed text-rose-200/70">
          {outcome.rawError}
        </p>
      </details>
    </div>
  );
}

export function AgentDashboard() {
  const {
    wallet,
    ledger,
    refreshBalance,
    addLog,
  } = useWallet();

  const [agentSession, setAgentSession] = useState<AgentSession | null>(null);
  const [agentResource, setAgentResource] = useState<AgentAccountResource | null>(null);
  const [agentBalance, setAgentBalance] = useState<bigint | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResourceError, setAgentResourceError] = useState<string | null>(null);

  const [maxPerTxInput, setMaxPerTxInput] = useState("4");
  const [dailyLimitInput, setDailyLimitInput] = useState("12");
  const [presetIds, setPresetIds] = useState<TargetPresetId[]>(["clob", "lending"]);
  const [formError, setFormError] = useState<string | null>(null);
  const [panelMessage, setPanelMessage] = useState<{
    tone: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const [registerStep, setRegisterStep] = useState<string | null>(null);
  const [updatePending, setUpdatePending] = useState(false);
  const [revokePending, setRevokePending] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [fundingAgent, setFundingAgent] = useState(false);

  const [recipient, setRecipient] = useState("");
  const [validAmountInput, setValidAmountInput] = useState("2");
  const [validPending, setValidPending] = useState(false);
  const [oversizedPending, setOversizedPending] = useState(false);
  const [validOutcome, setValidOutcome] = useState<TradeOutcome | null>(null);
  const [oversizedOutcome, setOversizedOutcome] = useState<TradeOutcome | null>(null);

  const [sponsor, setSponsor] = useState<SponsorInfo | null>(null);

  const lastSyncedRef = useRef("");

  // ---------------------------------------------------------------------------
  // Restore or create the agent session key (browser-only, sessionStorage)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      // Defer past the effect tick so state is only touched asynchronously.
      await Promise.resolve();
      if (cancelled) return;

      let restored = false;
      try {
        const raw = sessionStorage.getItem(AGENT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { privateKey?: string; publicKeyHex?: string };
          if (parsed.privateKey) {
            const account = restoreSlhDsaAccount(parsed.privateKey);
            if (cancelled) return;
            setAgentSession({
              account,
              address: account.accountAddress.toString(),
              publicKeyHex: parsed.publicKeyHex ?? account.publicKey.toString(),
              privateKey: parsed.privateKey,
            });
            restored = true;
          }
        }
      } catch {
        sessionStorage.removeItem(AGENT_STORAGE_KEY);
      }
      if (!restored) {
        try {
          const generated = generateSlhDsaAccount();
          sessionStorage.setItem(
            AGENT_STORAGE_KEY,
            JSON.stringify({
              privateKey: generated.privateKey,
              publicKeyHex: generated.publicKeyHex,
            }),
          );
          if (cancelled) return;
          setAgentSession({
            account: generated.account,
            address: generated.address,
            publicKeyHex: generated.publicKeyHex,
            privateKey: generated.privateKey,
          });
        } catch {
          // WebCrypto unavailable; the user can retry rotating the key.
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Poll AgentAccount resource + agent balance
  // ---------------------------------------------------------------------------
  const refreshAgent = useCallback(async (address: string) => {
    try {
      const [resource, balance] = await Promise.all([
        fetchAgentAccount(address),
        fetchTgrBalance(address),
      ]);
      setAgentResource(resource);
      setAgentBalance(balance);
      setAgentResourceError(null);
    } catch (error) {
      setAgentResourceError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    const address = agentSession?.address;
    if (!address) return;
    let cancelled = false;
    const load = async (showSpinner: boolean) => {
      if (showSpinner) setAgentLoading(true);
      try {
        const [resource, balance] = await Promise.all([
          fetchAgentAccount(address),
          fetchTgrBalance(address),
        ]);
        if (cancelled) return;
        setAgentResource(resource);
        setAgentBalance(balance);
        setAgentResourceError(null);
      } catch (error) {
        if (!cancelled) setAgentResourceError(errorMessage(error));
      } finally {
        if (showSpinner && !cancelled) setAgentLoading(false);
      }
    };
    void load(true);
    const timer = setInterval(() => void load(false), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [agentSession?.address]);

  // ---------------------------------------------------------------------------
  // Sync form with on-chain limits when the agent/resource changes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!agentSession || !agentResource) return;
    const key = `${agentSession.address}:${agentResource.maxSpendPerTx}:${agentResource.dailySpendLimit}:${[...agentResource.allowedTargets]
      .sort()
      .join(",")}`;
    if (lastSyncedRef.current === key) return;
    lastSyncedRef.current = key;
    setMaxPerTxInput(formatTgr(agentResource.maxSpendPerTx, 8));
    setDailyLimitInput(formatTgr(agentResource.dailySpendLimit, 8));
    setPresetIds(
      agentResource.allowedTargets.includes(AGENT_ACCOUNT_ADDRESS)
        ? ["clob", "lending"]
        : [],
    );
  }, [agentResource, agentSession]);

  // ---------------------------------------------------------------------------
  // Sponsor info
  // ---------------------------------------------------------------------------
  const refreshSponsor = useCallback(async () => {
    const info = await fetchSponsorInfo();
    if (info) setSponsor(info);
  }, []);

  useEffect(() => {
    const load = async () => {
      const info = await fetchSponsorInfo();
      if (info) setSponsor(info);
    };
    const initial = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 10_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const ownerAddress = wallet?.address ?? null;
  const registered = Boolean(agentResource);
  const isOwner = Boolean(
    agentResource && ownerAddress && agentResource.owner === ownerAddress,
  );
  const ownerMismatch = Boolean(
    agentResource && ownerAddress && agentResource.owner !== ownerAddress,
  );
  const revoked = Boolean(agentResource?.isRevoked);

  const registerPending = registerStep !== null;
  const ownerPending = registerPending || updatePending || revokePending;
  const agentPending = registerPending || validPending || oversizedPending;
  const anyPending = ownerPending || agentPending || rotating || fundingAgent;

  const allowedTargets = useMemo(() => {
    const addresses = new Set<string>();
    for (const preset of TARGET_PRESETS) {
      if (presetIds.includes(preset.id)) addresses.add(preset.address);
    }
    return Array.from(addresses);
  }, [presetIds]);

  const validAmountOctas = tryParseTgr(validAmountInput);

  const oversizedOctas = useMemo(() => {
    if (!agentResource) return null;
    const candidate = agentResource.maxSpendPerTx + 5n * OCTAS_PER_TGR;
    return candidate > U64_MAX ? agentResource.maxSpendPerTx : candidate;
  }, [agentResource]);

  const chainNow = ledger?.ledgerTimestampSecs ?? null;
  const resetAt = agentResource
    ? Number(agentResource.lastResetTimestamp) + DAILY_WINDOW_SECS
    : null;
  const resetElapsed = Boolean(
    agentResource && chainNow !== null && resetAt !== null && chainNow >= resetAt,
  );

  const effectiveResource = useMemo(() => {
    if (!agentResource) return null;
    if (resetElapsed) return { ...agentResource, spentToday: 0n };
    return agentResource;
  }, [agentResource, resetElapsed]);

  const validEvaluation =
    effectiveResource && validAmountOctas !== null && validAmountOctas > 0n
      ? evaluateAgentSpend({ resource: effectiveResource, amount: validAmountOctas })
      : null;
  const oversizedEvaluation =
    effectiveResource && oversizedOctas !== null
      ? evaluateAgentSpend({ resource: effectiveResource, amount: oversizedOctas })
      : null;

  const displaySpent = effectiveResource?.spentToday ?? 0n;
  const dailyLimit = agentResource?.dailySpendLimit ?? 0n;
  const dailyPct =
    dailyLimit > 0n
      ? Math.min(100, Number((displaySpent * 10_000n) / dailyLimit) / 100)
      : 0;
  const remainingDaily =
    dailyLimit > displaySpent ? dailyLimit - displaySpent : 0n;
  const resetCountdown =
    resetAt !== null && chainNow !== null && !resetElapsed
      ? formatCountdown(resetAt - chainNow)
      : null;

  const statusPill = !agentSession
    ? { tone: "slate" as Tone, label: "Loading key…" }
    : !agentResource
      ? { tone: "slate" as Tone, label: "Unregistered" }
      : revoked
        ? { tone: "rose" as Tone, label: "Revoked" }
        : isOwner
          ? { tone: "emerald" as Tone, label: "Active" }
          : !ownerAddress
            ? { tone: "cyan" as Tone, label: "Registered" }
            : { tone: "amber" as Tone, label: "Owner mismatch" };

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const togglePreset = (id: TargetPresetId) => {
    setPresetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setFormError(null);
  };

  const readLimits = (): {
    maxPerTx: bigint;
    daily: bigint;
    allowed: string[];
  } | null => {
    try {
      if (!maxPerTxInput.trim() || !dailyLimitInput.trim()) {
        throw new Error(
          "Enter both a max spend per transaction and a daily budget cap.",
        );
      }
      const max = parseTgrToOctas(maxPerTxInput);
      const daily = parseTgrToOctas(dailyLimitInput);
      if (max <= 0n) throw new Error("Max spend per transaction must be greater than 0 TGR.");
      if (daily <= 0n) throw new Error("Daily budget cap must be greater than 0 TGR.");
      if (daily < max) {
        throw new Error("Daily budget cap must be at least the max spend per transaction.");
      }
      if (max <= TX_GAS_BUDGET_OCTAS) {
        throw new Error(
          `Max spend per transaction must exceed the ~${formatTgr(TX_GAS_BUDGET_OCTAS, 2)} TGR gas budget, otherwise every agent transfer would be rejected.`,
        );
      }
      setFormError(null);
      return { maxPerTx: max, daily, allowed: allowedTargets };
    } catch (error) {
      setFormError(errorMessage(error));
      return null;
    }
  };

  const handleRotate = async () => {
    if (anyPending) return;
    setRotating(true);
    setPanelMessage(null);
    setFormError(null);
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      const generated = generateSlhDsaAccount();
      sessionStorage.setItem(
        AGENT_STORAGE_KEY,
        JSON.stringify({
          privateKey: generated.privateKey,
          publicKeyHex: generated.publicKeyHex,
        }),
      );
      lastSyncedRef.current = "";
      setAgentSession({
        account: generated.account,
        address: generated.address,
        publicKeyHex: generated.publicKeyHex,
        privateKey: generated.privateKey,
      });
      setAgentResource(null);
      setAgentBalance(null);
      setAgentResourceError(null);
      setValidOutcome(null);
      setOversizedOutcome(null);
      addLog({
        category: "agent",
        title: "Rotated agent session key",
        detail: `New SLH-DSA key · ${shortAddress(generated.address)}`,
        status: "info",
      });
    } catch (error) {
      setFormError(`Could not generate agent key: ${errorMessage(error)}`);
    } finally {
      setRotating(false);
    }
  };

  const handleFundAgent = async () => {
    if (!agentSession || anyPending) return;
    setFundingAgent(true);
    try {
      const result = await requestFaucet(agentSession.address, 10);
      if (!result.ok) throw new Error(result.error ?? "Faucet request failed");
      addLog({
        category: "agent",
        title: "Funded agent account +10 TGR",
        detail: shortAddress(agentSession.address),
        hash: result.hash,
        status: "success",
      });
      await refreshAgent(agentSession.address);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setFundingAgent(false);
    }
  };

  const handleRegister = async () => {
    if (!wallet || !agentSession) {
      setFormError("Connect a wallet before registering an agent session.");
      return;
    }
    if (anyPending) return;
    if (agentResource) {
      setFormError(
        isOwner
          ? "This agent is already registered. Use Update Guardrails instead."
          : "This agent address is already registered on-chain. Rotate to a fresh key.",
      );
      return;
    }
    const limits = readLimits();
    if (!limits) return;

    setPanelMessage(null);
    setFormError(null);
    setRegisterStep("Checking agent account…");
    try {
      const address = agentSession.address;
      const balance = agentBalance ?? 0n;
      if (balance < 5n * OCTAS_PER_TGR) {
        setRegisterStep("Funding agent account (+10 TGR from faucet)…");
        const fund = await requestFaucet(address, 10);
        if (!fund.ok) {
          throw new Error(`Could not fund agent account: ${fund.error}`);
        }
        addLog({
          category: "agent",
          title: "Funded agent account +10 TGR",
          detail: shortAddress(address),
          hash: fund.hash,
          status: "success",
        });
      }

      setRegisterStep("Building register_agent transaction (multi-agent + sponsored)…");
      const transaction = await aptos.transaction.build.multiAgent({
        sender: wallet.address,
        secondarySignerAddresses: [address],
        withFeePayer: true,
        options: {
          maxGasAmount: TX_MAX_GAS_AMOUNT,
          gasUnitPrice: GAS_UNIT_PRICE,
        },
        data: {
          function: AGENT_FUNCTIONS.register,
          functionArguments: [limits.maxPerTx, limits.daily, limits.allowed],
        },
      });

      setRegisterStep("Signing as owner (SLH-DSA-SHA2-128s)…");
      const ownerAuth = await aptos.transaction.sign({
        signer: wallet.account,
        transaction,
      });

      setRegisterStep("Signing as agent (SLH-DSA-SHA2-128s)…");
      const agentAuth = await aptos.transaction.sign({
        signer: agentSession.account,
        transaction,
      });

      setRegisterStep("Co-signing as fee payer & submitting via gas station…");
      const result = await requestSponsor(
        serializeForSponsor({
          type: "multiAgent",
          transaction,
          senderAuthenticator: ownerAuth,
          additionalSignersAuthenticators: [agentAuth],
        }),
      );
      if (!result.ok) throw new Error(result.error);
      if (!result.success) throw new Error(`Transaction failed: ${result.vmStatus}`);

      addLog({
        category: "guardrail",
        title: "Agent session registered on-chain",
        detail: `${shortAddress(address)} · max ${formatTgrLabel(limits.maxPerTx, 4)}/tx · daily ${formatTgrLabel(limits.daily, 4)}`,
        hash: result.hash,
        status: "success",
      });
      setPanelMessage({
        tone: "success",
        text: "Agent registered. Protocol guardrails are now live.",
      });
      lastSyncedRef.current = "";
      await Promise.all([
        refreshAgent(address),
        refreshBalance(),
        refreshSponsor(),
      ]);
    } catch (error) {
      const message = errorMessage(error);
      setPanelMessage({ tone: "error", text: message });
      addLog({
        category: "guardrail",
        title: "Register agent failed",
        detail: message,
        status: "error",
      });
    } finally {
      setRegisterStep(null);
    }
  };

  const handleUpdate = async () => {
    if (!wallet || !agentSession) {
      setFormError("Connect the owner wallet to update guardrails.");
      return;
    }
    if (anyPending) return;
    if (!agentResource || !isOwner) {
      setFormError("Only the registered owner can update this agent.");
      return;
    }
    if (revoked) {
      setFormError("Revoked agents cannot be reactivated. Rotate to a new agent key.");
      return;
    }
    const limits = readLimits();
    if (!limits) return;

    setUpdatePending(true);
    setPanelMessage(null);
    try {
      const transaction = await aptos.transaction.build.simple({
        sender: wallet.address,
        withFeePayer: true,
        options: {
          maxGasAmount: TX_MAX_GAS_AMOUNT,
          gasUnitPrice: GAS_UNIT_PRICE,
        },
        data: {
          function: AGENT_FUNCTIONS.update,
          functionArguments: [
            agentSession.address,
            limits.maxPerTx,
            limits.daily,
            limits.allowed,
          ],
        },
      });
      const senderAuth = await aptos.transaction.sign({
        signer: wallet.account,
        transaction,
      });
      const result = await requestSponsor(
        serializeForSponsor({
          type: "simple",
          transaction,
          senderAuthenticator: senderAuth,
        }),
      );
      if (!result.ok) throw new Error(result.error);
      if (!result.success) throw new Error(`Transaction failed: ${result.vmStatus}`);

      addLog({
        category: "guardrail",
        title: "Guardrails updated on-chain",
        detail: `max ${formatTgrLabel(limits.maxPerTx, 4)}/tx · daily ${formatTgrLabel(limits.daily, 4)} · targets ${limits.allowed.length ? limits.allowed.join(", ") : "none"}`,
        hash: result.hash,
        status: "success",
      });
      setPanelMessage({
        tone: "success",
        text: "Guardrail limits updated on-chain.",
      });
      await Promise.all([
        refreshAgent(agentSession.address),
        refreshBalance(),
        refreshSponsor(),
      ]);
    } catch (error) {
      const message = errorMessage(error);
      setPanelMessage({ tone: "error", text: message });
      addLog({
        category: "guardrail",
        title: "Update guardrails failed",
        detail: message,
        status: "error",
      });
    } finally {
      setUpdatePending(false);
    }
  };

  const handleRevoke = async () => {
    if (!wallet || !agentSession || !agentResource) return;
    if (anyPending) return;
    if (!isOwner) {
      setPanelMessage({
        tone: "error",
        text: "Only the registered owner wallet can revoke this agent.",
      });
      return;
    }
    if (revoked) return;

    setRevokePending(true);
    setPanelMessage(null);
    try {
      const transaction = await aptos.transaction.build.simple({
        sender: wallet.address,
        withFeePayer: true,
        options: {
          maxGasAmount: TX_MAX_GAS_AMOUNT,
          gasUnitPrice: GAS_UNIT_PRICE,
        },
        data: {
          function: AGENT_FUNCTIONS.revoke,
          functionArguments: [agentSession.address],
        },
      });
      const senderAuth = await aptos.transaction.sign({
        signer: wallet.account,
        transaction,
      });
      const result = await requestSponsor(
        serializeForSponsor({
          type: "simple",
          transaction,
          senderAuthenticator: senderAuth,
        }),
      );
      if (!result.ok) throw new Error(result.error);
      if (!result.success) throw new Error(`Transaction failed: ${result.vmStatus}`);

      setAgentResource((prev) => (prev ? { ...prev, isRevoked: true } : prev));
      addLog({
        category: "guardrail",
        title: "Kill switch: agent revoked",
        detail: `${shortAddress(agentSession.address)} · permanent revocation via 0x1::agent_account::revoke_agent`,
        hash: result.hash,
        status: "success",
      });
      setPanelMessage({
        tone: "success",
        text: "Agent revoked on-chain. All agent transactions are now blocked.",
      });
      await Promise.all([
        refreshAgent(agentSession.address),
        refreshBalance(),
        refreshSponsor(),
      ]);
    } catch (error) {
      const message = errorMessage(error);
      setPanelMessage({ tone: "error", text: message });
      addLog({
        category: "guardrail",
        title: "Revoke agent failed",
        detail: message,
        status: "error",
      });
    } finally {
      setRevokePending(false);
    }
  };

  const handleRunTrade = async (mode: "valid" | "oversized") => {
    if (!agentSession || !agentResource || !effectiveResource) return;
    const alreadyPending = mode === "valid" ? validPending : oversizedPending;
    if (alreadyPending || anyPending) return;
    if (revoked) return;

    const setPending = mode === "valid" ? setValidPending : setOversizedPending;
    const setOutcome = mode === "valid" ? setValidOutcome : setOversizedOutcome;

    let amountOctas: bigint;
    if (mode === "valid") {
      if (validAmountOctas === null || validAmountOctas <= 0n) {
        setOutcome({
          phase: "error",
          message: "Enter a valid transfer amount in TGR (up to 8 decimals).",
        });
        return;
      }
      amountOctas = validAmountOctas;
    } else {
      if (oversizedOctas === null) {
        setOutcome({
          phase: "error",
          message: "Register the agent before running the oversized test.",
        });
        return;
      }
      amountOctas = oversizedOctas;
    }

    let recipientAddr = recipient.trim();
    if (!recipientAddr) {
      recipientAddr = randomRecipient();
      setRecipient(recipientAddr);
    }
    if (!isValidAddress(recipientAddr)) {
      setOutcome({
        phase: "error",
        message: "Recipient is not a valid Aptos address.",
      });
      return;
    }
    recipientAddr = normalizeAddress(recipientAddr);
    if (recipientAddr !== recipient) setRecipient(recipientAddr);

    const evaluation = evaluateAgentSpend({
      resource: effectiveResource,
      amount: amountOctas,
    });

    setPending(true);
    setOutcome({
      phase: "pending",
      message: "Building & signing agent transfer (SLH-DSA-SHA2-128s)…",
    });
    try {
      const transaction = await aptos.transaction.build.simple({
        sender: agentSession.address,
        withFeePayer: true,
        options: {
          maxGasAmount: TX_MAX_GAS_AMOUNT,
          gasUnitPrice: GAS_UNIT_PRICE,
        },
        data: {
          function: APT_TRANSFER_FUNCTION,
          functionArguments: [recipientAddr, amountOctas],
        },
      });
      const senderAuth = await aptos.transaction.sign({
        signer: agentSession.account,
        transaction,
      });

      setOutcome({
        phase: "pending",
        message: "Submitting via gas station — awaiting node validation…",
      });
      const result = await requestSponsor(
        serializeForSponsor({
          type: "simple",
          transaction,
          senderAuthenticator: senderAuth,
        }),
      );

      if (result.ok && result.success) {
        setOutcome({
          phase: "success",
          hash: result.hash,
          gasUsed: result.gasUsed,
          amount: amountOctas,
          recipient: recipientAddr,
          totalSpend: evaluation.totalSpend,
        });
        addLog({
          category: "trade",
          title: "Agent transfer executed",
          detail: `${formatTgrLabel(amountOctas, 4)} → ${shortAddress(recipientAddr)} · protocol spend ${formatTgrLabel(evaluation.totalSpend, 4)}`,
          hash: result.hash,
          status: "success",
        });
      } else {
        const errorText = result.ok
          ? `Transaction aborted: ${result.vmStatus}`
          : result.error;
        const vmErrorCode = result.ok ? null : (result.vmErrorCode ?? null);
        const vmStatusName = result.ok ? result.vmStatus : (result.vmStatusName ?? null);
        const rejection = describeGuardrailRejection({
          vmErrorCode,
          vmStatusName,
          error: errorText,
          expectedErrorCode: evaluation.expectedErrorCode,
        });
        setOutcome({
          phase: "rejected",
          title: rejection.title,
          codeName: rejection.codeName,
          message: rejection.explanation,
          rawError: errorText,
          vmErrorCode,
          vmStatusName,
          isGuardrail: rejection.isGuardrail,
          amount: amountOctas,
          recipient: recipientAddr,
          totalSpend: evaluation.totalSpend,
        });
        addLog({
          category: "guardrail",
          title: `${rejection.title}: ${rejection.codeName}`,
          detail: `${formatTgrLabel(amountOctas, 4)} → ${shortAddress(recipientAddr)} · protocol spend ${formatTgrLabel(evaluation.totalSpend, 4)}`,
          status: "rejected",
        });
      }
      await Promise.all([
        refreshAgent(agentSession.address),
        refreshSponsor(),
        refreshBalance(),
      ]);
    } catch (error) {
      const message = errorMessage(error);
      setOutcome({ phase: "error", message });
      addLog({
        category: "trade",
        title: "Trade simulation failed",
        detail: message,
        status: "error",
      });
    } finally {
      setPending(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------
  const registerButtonLabel = registerStep
    ? registerStep
    : rotating
      ? "Generating agent key…"
      : "Register Agent Session";

  const canRegister = Boolean(wallet && agentSession && !registered && !anyPending);
  const canUpdate = Boolean(
    wallet && agentSession && registered && isOwner && !revoked && !anyPending,
  );
  const canRevoke = Boolean(
    wallet && agentSession && registered && isOwner && !revoked && !anyPending,
  );
  const canSimulate = Boolean(
    agentSession && registered && !revoked && !anyPending,
  );

  const maxPerTxForDisplay = agentResource?.maxSpendPerTx ?? 0n;
  const oversizedDisplay =
    oversizedOctas !== null ? formatTgrLabel(oversizedOctas, 4) : "—";
  const gasBudgetLabel = formatTgrLabel(TX_GAS_BUDGET_OCTAS, 4);

  return (
    <>
      {/* ================================================================== */}
      {/* Agent session + guardrails                                          */}
      {/* ================================================================== */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* -------------------------- Agent key card ----------------------- */}
        <section className="glass-panel flex flex-col p-5 sm:p-6">
          <div className="pointer-events-none absolute -left-24 -top-24 h-56 w-56 rounded-full bg-violet-500/10 blur-3xl" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-violet-400/20 bg-violet-400/10 text-violet-300">
                <KeyRound className="h-4 w-4" />
              </span>
              <div>
                <p className="eyebrow">Agent session key</p>
                <h2 className="text-sm font-semibold text-white">
                  Delegated AI authority
                </h2>
              </div>
            </div>
            <Pill tone={statusPill.tone}>{statusPill.label}</Pill>
          </div>

          {!agentSession ? (
            <div className="relative mt-5 flex items-center gap-2 rounded-xl border border-white/[0.07] bg-black/25 px-3 py-4 text-xs text-slate-400">
              <LoaderCircle className="h-4 w-4 animate-spin text-violet-300" />
              Provisioning a quantum-safe SLH-DSA agent key…
            </div>
          ) : (
            <div className="relative mt-5 space-y-4">
              {/* Agent identity */}
              <div className="rounded-xl border border-white/[0.07] bg-black/30 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-lg border border-violet-400/20 bg-violet-400/10 text-violet-200">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="text-xs font-semibold text-slate-100">
                        Agent account
                      </p>
                      <p className="text-[10px] text-slate-500">
                        SLH-DSA-SHA2-128s · session-stored key
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRotate}
                    disabled={anyPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-violet-400/30 hover:bg-violet-400/10 hover:text-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${rotating ? "animate-spin" : ""}`}
                    />
                    {rotating ? "Rotating…" : "Rotate key"}
                  </button>
                </div>

                <div className="mt-3 space-y-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="eyebrow">Agent address</span>
                      <CopyButton
                        text={agentSession.address}
                        label="Copy agent address"
                      />
                    </div>
                    <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-slate-300">
                      {agentSession.address}
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="eyebrow">Public key</span>
                      <CopyButton
                        text={agentSession.publicKeyHex}
                        label="Copy agent public key"
                      />
                    </div>
                    <p
                      className="mt-1 truncate font-mono text-[10px] text-slate-500"
                      title={agentSession.publicKeyHex}
                    >
                      {shortAddress(agentSession.publicKeyHex, 18, 12)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Coins className="h-3.5 w-3.5 text-amber-300" />
                      Agent balance:{" "}
                      <span className="font-mono text-slate-200">
                        {agentBalance !== null
                          ? `${formatTgr(agentBalance, 4)} ${TGR_SYMBOL}`
                          : "—"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleFundAgent}
                      disabled={anyPending}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-slate-300 transition hover:border-emerald-400/30 hover:bg-emerald-400/10 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {fundingAgent ? (
                        <LoaderCircle className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      10 TGR
                    </button>
                  </div>
                </div>
              </div>

              {/* Guardrail form */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="eyebrow">Max spend / tx</span>
                    <div className="relative mt-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={maxPerTxInput}
                        onChange={(event) => {
                          setMaxPerTxInput(event.target.value);
                          setFormError(null);
                        }}
                        placeholder="4"
                        aria-label="Max spend per transaction in TGR"
                        className="input-dark pr-12"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        {TGR_SYMBOL}
                      </span>
                    </div>
                  </label>
                  <label className="block">
                    <span className="eyebrow">Daily budget cap</span>
                    <div className="relative mt-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={dailyLimitInput}
                        onChange={(event) => {
                          setDailyLimitInput(event.target.value);
                          setFormError(null);
                        }}
                        placeholder="12"
                        aria-label="Daily budget cap in TGR"
                        className="input-dark pr-12"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                        {TGR_SYMBOL}
                      </span>
                    </div>
                  </label>
                </div>

                <div className="flex items-start gap-2 rounded-xl border border-amber-400/15 bg-amber-400/[0.04] px-3 py-2 text-[11px] leading-relaxed text-amber-100/70">
                  <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300/80" />
                  <span>
                    The protocol counts{" "}
                    <span className="font-mono text-amber-100">
                      gas_unit_price × max_gas_units
                    </span>{" "}
                    ({gasBudgetLabel} reserve) toward both limits, even though the
                    gas station pays the fee.
                  </span>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="eyebrow">Whitelisted target modules</span>
                    <span className="font-mono text-[10px] text-slate-500">
                      allowed_targets: [
                      {allowedTargets.length
                        ? allowedTargets.map((a) => `"${a}"`).join(", ")
                        : ""}
                      ]
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {TARGET_PRESETS.map((preset) => {
                      const active = presetIds.includes(preset.id);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => togglePreset(preset.id)}
                          aria-pressed={active}
                          disabled={anyPending}
                          className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                            active
                              ? "border-emerald-400/35 bg-emerald-400/[0.08] shadow-[inset_0_0_0_1px_rgba(52,211,153,0.08)]"
                              : "border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
                          }`}
                        >
                          <span
                            className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-md border transition ${
                              active
                                ? "border-emerald-400 bg-emerald-400 text-slate-950"
                                : "border-white/20 bg-white/[0.03] text-transparent"
                            }`}
                          >
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-mono text-[11px] font-medium text-slate-100">
                              {preset.module}
                            </span>
                            <span className="mt-0.5 block text-[10px] leading-snug text-slate-500">
                              {preset.label} · {preset.blurb}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                    Both enshrined modules deploy at module address{" "}
                    <span className="font-mono text-slate-400">0x1</span>; the
                    protocol allowlist stores module addresses, so either preset
                    resolves to <span className="font-mono text-slate-400">0x1</span>.
                  </p>
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.08] px-3 py-2.5 text-xs leading-relaxed text-rose-200"
                >
                  <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span className="break-words">{formError}</span>
                </div>
              )}

              {panelMessage && (
                <div
                  role="status"
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    panelMessage.tone === "success"
                      ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-100"
                      : panelMessage.tone === "error"
                        ? "border-rose-400/25 bg-rose-500/[0.08] text-rose-200"
                        : "border-cyan-400/20 bg-cyan-400/[0.06] text-cyan-100"
                  }`}
                >
                  {panelMessage.tone === "success" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                  )}
                  <span className="break-words">{panelMessage.text}</span>
                </div>
              )}

              {registerPending && (
                <PendingLine text={registerStep ?? "Registering agent…"} />
              )}
              {updatePending && (
                <PendingLine text="Signing & submitting guardrail update (SLH-DSA)…" />
              )}
              {revokePending && (
                <PendingLine text="Signing & submitting revoke_agent (SLH-DSA)…" />
              )}

              {/* Primary action */}
              {!registered ? (
                <>
                  <button
                    type="button"
                    onClick={handleRegister}
                    disabled={!canRegister}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-indigo-500 to-cyan-500 px-4 py-3 text-sm font-semibold text-white shadow-[0_12px_35px_-14px_rgba(139,92,246,0.9)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {registerPending ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    {registerButtonLabel}
                  </button>
                  <p className="text-center text-[10px] leading-relaxed text-slate-500">
                    Owner + agent co-sign via SLH-DSA · fee paid by gas station ·
                    agent auto-funded with 10 TGR if needed
                  </p>
                </>
              ) : revoked ? (
                <div className="rounded-xl border border-rose-400/25 bg-rose-500/[0.08] px-3 py-2.5 text-xs leading-relaxed text-rose-200">
                  This agent was revoked on-chain. Revocation is permanent —
                  rotate to a fresh agent key to delegate again.
                </div>
              ) : !isOwner ? (
                <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-xs leading-relaxed text-amber-100/85">
                  {!ownerAddress
                    ? "Connect the owner wallet to update limits or use the kill switch."
                    : "This agent address is owned by a different wallet. Rotate to a fresh key to control it."}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleUpdate}
                  disabled={!canUpdate}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-400/15 px-4 py-3 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-400/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {updatePending ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {updatePending ? "Updating guardrails…" : "Update Guardrails"}
                </button>
              )}
            </div>
          )}
        </section>

        {/* ------------------------ Guardrail monitor ---------------------- */}
        <section className="glass-panel flex flex-col p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div>
                <p className="eyebrow">Guardrail monitor</p>
                <h2 className="text-sm font-semibold text-white">
                  Live protocol state
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    agentLoading
                      ? "animate-pulse bg-cyan-400"
                      : registered
                        ? revoked
                          ? "bg-rose-500"
                          : "bg-emerald-400"
                        : "bg-slate-600"
                  }`}
                />
                {agentLoading ? "Syncing" : "Live · 5s"}
              </span>
              <button
                type="button"
                onClick={() => agentSession && refreshAgent(agentSession.address)}
                title="Refresh agent resource"
                aria-label="Refresh agent resource"
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-slate-400 transition hover:border-white/20 hover:text-slate-100"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${agentLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          <div className="relative mt-5 flex flex-1 flex-col gap-4">
            {agentResourceError && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2 text-[11px] text-amber-100/80">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>
                  Unable to read AgentAccount: {agentResourceError}. Retrying
                  every 5s.
                </span>
              </div>
            )}

            {!agentSession ? (
              <div className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.08] bg-black/20 px-4 py-10 text-xs text-slate-500">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Loading agent session…
              </div>
            ) : !agentResource ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.08] bg-black/20 px-4 py-10 text-center">
                <span className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-slate-500">
                  <ShieldAlert className="h-4 w-4" />
                </span>
                <p className="text-sm font-medium text-slate-300">
                  No AgentAccount resource
                </p>
                <p className="max-w-xs text-[11px] leading-relaxed text-slate-500">
                  This agent key is not registered on-chain yet. Configure limits
                  and register the session to activate protocol-enforced
                  guardrails.
                </p>
              </div>
            ) : (
              <>
                {/* Status banner */}
                {revoked ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-gradient-to-r from-rose-500/[0.14] to-rose-500/[0.04] px-3.5 py-3">
                    <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-rose-200">
                        Revoked · kill switch engaged
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-rose-100/70">
                        Agent transactions are rejected in the prologue with{" "}
                        <span className="font-mono">EAGENT_REVOKED</span>.
                        Revocation is permanent.
                      </p>
                    </div>
                  </div>
                ) : isOwner ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] px-3.5 py-2.5 text-[11px] text-emerald-100">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span>
                      Active guardrails · owner verified (
                      <span className="font-mono">
                        {shortAddress(agentResource.owner)}
                      </span>
                      )
                    </span>
                  </div>
                ) : ownerMismatch ? (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-100/85">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <span>
                      Registered to owner{" "}
                      <span className="font-mono">
                        {shortAddress(agentResource.owner)}
                      </span>{" "}
                      — switch to that wallet to update limits or revoke.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.05] px-3.5 py-2.5 text-[11px] text-cyan-100">
                    <Info className="h-4 w-4 shrink-0 text-cyan-300" />
                    Registered on-chain · connect the owner wallet to manage it.
                  </div>
                )}

                {/* Daily spend progress */}
                <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow">Spent today / daily limit</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {dailyPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-[22px] font-semibold leading-none text-white">
                      {formatTgr(displaySpent, 4)}
                    </span>
                    <span className="text-xs text-slate-500">/</span>
                    <span className="font-mono text-sm text-slate-300">
                      {formatTgr(agentResource.dailySpendLimit, 4)} {TGR_SYMBOL}
                    </span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        dailyPct >= 100
                          ? "bg-gradient-to-r from-rose-500 to-red-400"
                          : dailyPct >= 70
                            ? "bg-gradient-to-r from-amber-400 to-orange-400"
                            : "bg-gradient-to-r from-emerald-400 to-cyan-400"
                      }`}
                      style={{ width: `${Math.max(dailyPct, displaySpent > 0n ? 2 : 0)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span>
                      Remaining{" "}
                      <span className="font-mono text-slate-300">
                        {formatTgr(remainingDaily, 4)} {TGR_SYMBOL}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {resetElapsed
                        ? "Window elapsed · resets on next agent tx"
                        : resetCountdown
                          ? `Resets in ${resetCountdown} (chain time)`
                          : "Reset window 24h"}
                    </span>
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-2 gap-2.5">
                  <StatTile
                    label="Max spend / tx"
                    value={`${formatTgr(agentResource.maxSpendPerTx, 4)} ${TGR_SYMBOL}`}
                    hint={`incl. ${gasBudgetLabel} gas reserve`}
                  />
                  <StatTile
                    label="Daily limit"
                    value={`${formatTgr(agentResource.dailySpendLimit, 4)} ${TGR_SYMBOL}`}
                    hint="24h rolling reset window"
                  />
                  <StatTile
                    label="spent_today (on-chain)"
                    value={`${formatTgr(agentResource.spentToday, 4)} ${TGR_SYMBOL}`}
                    hint={resetElapsed ? "Stale — window elapsed" : "Charged at prologue"}
                  />
                  <StatTile
                    label="Agent balance"
                    value={
                      agentBalance !== null
                        ? `${formatTgr(agentBalance, 4)} ${TGR_SYMBOL}`
                        : "—"
                    }
                    hint="Funds agent transfers"
                  />
                </div>

                {/* Whitelist badges */}
                <div>
                  <p className="eyebrow">Whitelisted target modules</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {agentResource.allowedTargets.length === 0 ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/25 bg-rose-500/[0.08] px-2 py-1 text-[10px] font-medium text-rose-200">
                        <Ban className="h-3 w-3" />
                        No targets — every agent call fails with
                        ETARGET_NOT_ALLOWED
                      </span>
                    ) : (
                      agentResource.allowedTargets.map((target) => {
                        const presets = TARGET_PRESETS.filter(
                          (preset) => preset.address === target,
                        );
                        if (presets.length === 0) {
                          return (
                            <span
                              key={target}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-slate-300"
                            >
                              <Check className="h-3 w-3 text-emerald-400" />
                              {target}
                            </span>
                          );
                        }
                        return presets.map((preset) => (
                          <span
                            key={`${target}-${preset.id}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.07] px-2 py-1 font-mono text-[10px] text-emerald-100"
                          >
                            <Check className="h-3 w-3 text-emerald-400" />
                            {preset.module}
                          </span>
                        ));
                      })
                    )}
                  </div>
                  {agentResource.allowedTargets.includes(AGENT_ACCOUNT_ADDRESS) && (
                    <p className="mt-1.5 text-[10px] text-slate-500">
                      Resolved module address:{" "}
                      <span className="font-mono text-slate-400">
                        {AGENT_ACCOUNT_ADDRESS}
                      </span>{" "}
                      (matches both enshrined modules)
                    </p>
                  )}
                </div>

                {/* Kill switch */}
                <div className="mt-auto space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={handleRevoke}
                    disabled={!canRevoke}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 via-red-500 to-rose-600 px-4 py-3.5 text-sm font-bold uppercase tracking-[0.08em] text-white shadow-[0_14px_40px_-14px_rgba(244,63,94,0.9)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
                  >
                    {revokePending ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                    ) : revoked ? (
                      <Ban className="h-4 w-4" />
                    ) : (
                      <OctagonAlert className="h-4 w-4" />
                    )}
                    {revokePending
                      ? "Revoking Agent…"
                      : revoked
                        ? "Agent Revoked"
                        : "Revoke Agent Immediately"}
                  </button>
                  <p className="text-center text-[10px] leading-relaxed text-slate-500">
                    Owner-signed kill switch ·{" "}
                    <span className="font-mono text-slate-400">
                      0x1::agent_account::revoke_agent
                    </span>{" "}
                    · gas sponsored · permanent
                  </p>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      {/* ================================================================== */}
      {/* Trade simulator                                                     */}
      {/* ================================================================== */}
      <section className="glass-panel p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-32 top-0 h-64 w-64 rounded-full bg-amber-500/[0.07] blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg border border-amber-400/20 bg-amber-400/10 text-amber-300">
              <Play className="h-4 w-4" />
            </span>
            <div>
              <p className="eyebrow">Simulation lab</p>
              <h2 className="text-sm font-semibold text-white">
                Simulate Agent Trade
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2">
            <Fuel className="h-4 w-4 shrink-0 text-cyan-300" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-200">
                Gas Station ·{" "}
                <span className="font-mono text-slate-400">
                  {sponsor ? shortAddress(sponsor.address, 8, 6) : "loading…"}
                </span>
              </p>
              <p className="text-[10px] text-slate-500">
                {sponsor
                  ? `${sponsor.balanceTgr} TGR · auto-refills when low`
                  : "Fetching sponsor balance…"}
              </p>
            </div>
            {sponsor && (
              <CopyButton
                text={sponsor.address}
                label="Copy sponsor address"
                className="p-1"
                iconClassName="h-3 w-3"
              />
            )}
          </div>
        </div>

        <p className="relative mt-3 max-w-3xl text-[12px] leading-relaxed text-slate-400">
          Both tests sign a real transfer with the agent key and submit it through
          the sponsored gas station. The <span className="text-emerald-300">valid</span>{" "}
          transfer fits inside the agent&apos;s limits and settles on-chain; the{" "}
          <span className="text-rose-300">oversized</span> transfer proves the
          protocol itself rejects anything above{" "}
          <span className="font-mono text-slate-300">max_spend_per_tx</span> before
          execution.
        </p>

        {/* Recipient */}
        <div className="relative mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="eyebrow">Recipient address</span>
            <input
              type="text"
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
              spellCheck={false}
              placeholder="0x… (leave blank to auto-generate on run)"
              aria-label="Transfer recipient address"
              className="input-dark mt-1.5 font-mono text-[11px]"
            />
          </label>
          <button
            type="button"
            onClick={() => setRecipient(randomRecipient())}
            className="inline-flex h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Randomize
          </button>
        </div>

        <div className="relative mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* -------------------------- Valid transfer -------------------- */}
          <div className="flex flex-col gap-3 rounded-2xl border border-emerald-400/15 bg-gradient-to-b from-emerald-400/[0.05] to-transparent p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
                <div>
                  <h3 className="text-[13px] font-semibold text-white">
                    Valid transfer
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    Within per-tx max, daily budget & whitelist
                  </p>
                </div>
              </div>
              {validEvaluation ? (
                validEvaluation.expectedErrorCode === null ? (
                  <Pill tone="emerald">
                    <Check className="h-3 w-3" />
                    Passes guardrails
                  </Pill>
                ) : (
                  <Pill tone="rose">
                    <TriangleAlert className="h-3 w-3" />
                    {AGENT_ERRORS[validEvaluation.expectedErrorCode]?.name ?? "Blocked"}
                  </Pill>
                )
              ) : (
                <Pill tone="slate">Awaiting agent</Pill>
              )}
            </div>

            <label className="block">
              <span className="eyebrow">Transfer amount</span>
              <div className="relative mt-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  value={validAmountInput}
                  onChange={(event) => setValidAmountInput(event.target.value)}
                  aria-label="Valid transfer amount in TGR"
                  className="input-dark pr-12 font-mono"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  {TGR_SYMBOL}
                </span>
              </div>
            </label>

            {/* Pre-flight breakdown */}
            <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Transfer</span>
                <span className="font-mono text-slate-200">
                  {validAmountOctas !== null
                    ? formatTgrLabel(validAmountOctas, 4)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">+ Gas budget counted</span>
                <span className="font-mono text-slate-200">
                  {gasBudgetLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1.5">
                <span className="text-slate-400">Protocol total spend</span>
                <span className="font-mono font-medium text-emerald-200">
                  {validEvaluation
                    ? formatTgrLabel(validEvaluation.totalSpend, 4)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Per-tx cap</span>
                <span className="font-mono">
                  {registered
                    ? formatTgrLabel(maxPerTxForDisplay, 4)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Daily after trade</span>
                <span className="font-mono">
                  {validEvaluation && registered
                    ? `${formatTgrLabel(displaySpent + validEvaluation.totalSpend, 4)} / ${formatTgrLabel(dailyLimit, 4)}`
                    : "—"}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunTrade("valid")}
              disabled={!canSimulate}
              className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {validPending ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {validPending ? "Simulating valid trade…" : "Simulate Valid Agent Trade"}
            </button>

            {validOutcome && <OutcomeBox outcome={validOutcome} />}
          </div>

          {/* ------------------------ Oversized transfer ------------------ */}
          <div className="flex flex-col gap-3 rounded-2xl border border-rose-400/15 bg-gradient-to-b from-rose-500/[0.05] to-transparent p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
                <div>
                  <h3 className="text-[13px] font-semibold text-white">
                    Oversized transfer
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    Deliberately exceeds the per-transaction guardrail
                  </p>
                </div>
              </div>
              <Pill tone="rose">
                <Ban className="h-3 w-3" />
                Expected block
              </Pill>
            </div>

            <div>
              <span className="eyebrow">Transfer amount (auto)</span>
              <div className="mt-1.5 flex h-[42px] items-center justify-between rounded-xl border border-rose-400/20 bg-rose-500/[0.04] px-3">
                <span className="font-mono text-sm font-medium text-rose-100">
                  {oversizedDisplay}
                </span>
                <span className="text-[10px] uppercase tracking-[0.12em] text-slate-500">
                  max / tx + 5 {TGR_SYMBOL}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Transfer</span>
                <span className="font-mono text-slate-200">
                  {oversizedDisplay}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">+ Gas budget counted</span>
                <span className="font-mono text-slate-200">
                  {gasBudgetLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1.5">
                <span className="text-slate-400">Protocol total spend</span>
                <span className="font-mono font-medium text-rose-200">
                  {oversizedEvaluation
                    ? formatTgrLabel(oversizedEvaluation.totalSpend, 4)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Per-tx cap</span>
                <span className="font-mono">
                  {registered
                    ? formatTgrLabel(maxPerTxForDisplay, 4)
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>Expected rejection</span>
                <span className="font-mono text-rose-300/80">
                  {oversizedEvaluation?.expectedErrorCode
                    ? (AGENT_ERRORS[oversizedEvaluation.expectedErrorCode]?.name ??
                      "VM_ERROR")
                    : "—"}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunTrade("oversized")}
              disabled={!canSimulate}
              className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-sm font-semibold text-rose-100 transition hover:bg-rose-500/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {oversizedPending ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              {oversizedPending
                ? "Submitting oversized trade…"
                : "Simulate Oversized Transfer"}
            </button>

            {oversizedOutcome && <OutcomeBox outcome={oversizedOutcome} />}
          </div>
        </div>

        {!registered && agentSession && (
          <div className="relative mt-4 flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.05] px-3 py-2.5 text-[11px] text-cyan-100/85">
            <Server className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
            Register the agent session to enable the trade simulator. Both
            buttons must send real transactions through the node so the protocol
            guardrails can be observed.
          </div>
        )}
        {revoked && (
          <div className="relative mt-4 flex items-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.07] px-3 py-2.5 text-[11px] text-rose-200">
            <Ban className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            Agent is revoked — even a valid transfer would now be blocked with
            EAGENT_REVOKED. Rotate to a new agent key to run the simulator again.
          </div>
        )}
      </section>
    </>
  );
}
