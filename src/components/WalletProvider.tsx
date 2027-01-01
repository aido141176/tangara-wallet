"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Account } from "@aptos-labs/ts-sdk";
import {
  EphemeralKeyPair,
  KeylessAccount,
  deriveKeylessAccount,
} from "@aptos-labs/ts-sdk/keyless";
import {
  bytesToHex,
  errorMessage,
  fetchLedgerInfo,
  fetchMaxTgrSupply,
  fetchTgrBalance,
  fetchTgrCirculatingSupply,
  generateSlhDsaAccount,
  hexToBytes,
  octasToTgr,
  requestFaucet,
  restoreSlhDsaAccount,
  shortAddress,
  tangaraConfig,
  type LedgerInfo,
} from "@/lib/tangara";

const LOCAL_SESSION_KEY = "tangara.wallet.local.v1";
const KEYLESS_SESSION_KEY = "tangara.wallet.keyless.v1";
const KEYLESS_EPHEMERAL_KEY = "tangara.wallet.ephemeral.v1";

export type WalletKind = "local" | "keyless";

export interface WalletSession {
  kind: WalletKind;
  label: string;
  address: string;
  account: Account;
  email?: string;
}

export type ActivityCategory = "wallet" | "agent" | "guardrail" | "trade";
export type ActivityStatus = "success" | "rejected" | "error" | "info";

export interface ActivityLogEntry {
  id: string;
  time: number;
  category: ActivityCategory;
  title: string;
  detail?: string;
  status: ActivityStatus;
  hash?: string;
}

type WalletBusy = "dev" | "keyless" | null;

interface WalletContextValue {
  wallet: WalletSession | null;
  restoring: boolean;
  busy: WalletBusy;
  balance: bigint | null;
  balanceLoading: boolean;
  maxSupply: bigint | null;
  circulatingSupply: bigint | null;
  ledger: LedgerInfo | null;
  networkOnline: boolean;
  networkError: string | null;
  error: string | null;
  info: string | null;
  clearMessages: () => void;
  createDevAccount: () => Promise<void>;
  startGoogleLogin: () => void;
  disconnect: () => void;
  faucet: (amountTgr?: number) => Promise<boolean>;
  refreshBalance: () => Promise<void>;
  addLog: (entry: Omit<ActivityLogEntry, "id" | "time">) => void;
  logs: ActivityLogEntry[];
}

const WalletContext = createContext<WalletContextValue | null>(null);

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const part = jwt.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<WalletSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState<WalletBusy>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [maxSupply, setMaxSupply] = useState<bigint | null>(null);
  const [circulatingSupply, setCirculatingSupply] = useState<bigint | null>(null);
  const [ledger, setLedger] = useState<LedgerInfo | null>(null);
  const [networkOnline, setNetworkOnline] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const walletRef = useRef<WalletSession | null>(null);
  const callbackStartedRef = useRef(false);

  useEffect(() => {
    walletRef.current = wallet;
  }, [wallet]);

  const clearMessages = useCallback(() => {
    setError(null);
    setInfo(null);
  }, []);

  const addLog = useCallback(
    (entry: Omit<ActivityLogEntry, "id" | "time">) => {
      const log: ActivityLogEntry = {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        time: Date.now(),
      };
      setLogs((prev) => [log, ...prev].slice(0, 40));
    },
    [],
  );

  const refreshBalance = useCallback(async () => {
    const current = walletRef.current;
    if (!current) {
      setBalance(null);
      return;
    }
    try {
      const next = await fetchTgrBalance(current.address);
      if (walletRef.current?.address === current.address) {
        setBalance(next);
      }
    } catch {
      // Network hiccups are surfaced by the ledger poller; keep the last value.
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Session restore + Google Keyless redirect callback
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    const restore = async () => {
      // Defer past the effect tick so state is only touched asynchronously.
      await Promise.resolve();
      if (cancelled) return;

      // Restore a local dev account or a previously derived Keyless account.
      try {
        const local = sessionStorage.getItem(LOCAL_SESSION_KEY);
        if (local) {
          const parsed = JSON.parse(local) as { privateKey?: string };
          if (parsed.privateKey) {
            const account = restoreSlhDsaAccount(parsed.privateKey);
            if (cancelled) return;
            setWallet({
              kind: "local",
              label: "Quick Local Dev Account",
              address: account.accountAddress.toString(),
              account,
            });
          }
        } else {
          const keyless = sessionStorage.getItem(KEYLESS_SESSION_KEY);
          if (keyless) {
            const parsed = JSON.parse(keyless) as { accountBytes?: string; email?: string };
            if (parsed.accountBytes) {
              const account = KeylessAccount.fromBytes(hexToBytes(parsed.accountBytes));
              if (cancelled) return;
              setWallet({
                kind: "keyless",
                label: "Google Keyless Account",
                address: account.accountAddress.toString(),
                account,
                email: parsed.email,
              });
            }
          }
        }
      } catch {
        sessionStorage.removeItem(LOCAL_SESSION_KEY);
        sessionStorage.removeItem(KEYLESS_SESSION_KEY);
      }
      if (cancelled) return;
      setRestoring(false);

      // Google OAuth returns the id_token in the URL fragment.
      if (callbackStartedRef.current) return;
      const hash = window.location.hash.replace(/^#/, "");
      if (!hash) return;
      const params = new URLSearchParams(hash);
      const idToken = params.get("id_token");
      const state = params.get("state");
      if (!idToken || !state) return;

      callbackStartedRef.current = true;
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );

      let stored: { state?: string; bytes?: string } | null = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(KEYLESS_EPHEMERAL_KEY) ?? "null") as {
          state?: string;
          bytes?: string;
        } | null;
      } catch {
        stored = null;
      }
      sessionStorage.removeItem(KEYLESS_EPHEMERAL_KEY);

      if (!stored?.bytes || stored.state !== state) {
        setError("Google login state mismatch. Please try signing in again.");
        return;
      }

      const ephemeralBytes = stored.bytes;
      setBusy("keyless");
      setError(null);
      try {
        const ephemeralKeyPair = EphemeralKeyPair.fromBytes(hexToBytes(ephemeralBytes));
        const account = await deriveKeylessAccount({
          aptosConfig: tangaraConfig,
          jwt: idToken,
          ephemeralKeyPair,
        });
        if (cancelled) return;
        const payload = decodeJwtPayload(idToken);
        const email =
          typeof payload?.email === "string" ? payload.email : undefined;
        sessionStorage.setItem(
          KEYLESS_SESSION_KEY,
          JSON.stringify({
            accountBytes: bytesToHex(account.bcsToBytes()),
            email,
          }),
        );
        sessionStorage.removeItem(LOCAL_SESSION_KEY);
        setBalance(null);
        const session: WalletSession = {
          kind: "keyless",
          label: "Google Keyless Account",
          address: account.accountAddress.toString(),
          account,
          email,
        };
        walletRef.current = session;
        setWallet(session);
        addLog({
          category: "wallet",
          title: "Signed in with Google Keyless",
          detail: email ?? shortAddress(account.accountAddress.toString()),
          status: "success",
        });
        setInfo("Keyless account derived from your Google identity.");
      } catch (err) {
        if (!cancelled) {
          setError(`Google Keyless login failed: ${errorMessage(err)}`);
        }
      } finally {
        if (!cancelled) setBusy(null);
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [addLog]);

  // ---------------------------------------------------------------------------
  // Live balance polling
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const address = wallet?.address;
    if (!address) return;
    let cancelled = false;
    const load = async () => {
      setBalanceLoading(true);
      try {
        const next = await fetchTgrBalance(address);
        if (!cancelled && walletRef.current?.address === address) {
          setBalance(next);
        }
      } catch {
        // keep last known balance
      } finally {
        if (!cancelled) setBalanceLoading(false);
      }
    };
    void load();
    const timer = setInterval(load, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [wallet?.address]);

  // ---------------------------------------------------------------------------
  // Ledger info polling
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const next = await fetchLedgerInfo();
        if (cancelled) return;
        setLedger(next);
        setNetworkOnline(true);
        setNetworkError(null);
      } catch (err) {
        if (cancelled) return;
        setNetworkOnline(false);
        setNetworkError(errorMessage(err));
      }
    };
    void load();
    const timer = setInterval(load, 6000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Protocol supply stats (hard cap + circulating supply)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    fetchMaxTgrSupply()
      .then((value) => {
        if (!cancelled) setMaxSupply(value);
      })
      .catch(() => {});
    fetchTgrCirculatingSupply()
      .then((value) => {
        if (!cancelled) setCirculatingSupply(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  const createDevAccount = useCallback(async () => {
    clearMessages();
    setBusy("dev");
    try {
      // Yield a frame so the loading state paints before the CPU-heavy keygen.
      await new Promise((resolve) => setTimeout(resolve, 40));
      const generated = generateSlhDsaAccount();
      sessionStorage.setItem(
        LOCAL_SESSION_KEY,
        JSON.stringify({ privateKey: generated.privateKey }),
      );
      sessionStorage.removeItem(KEYLESS_SESSION_KEY);
      const session: WalletSession = {
        kind: "local",
        label: "Quick Local Dev Account",
        address: generated.address,
        account: generated.account,
      };
      walletRef.current = session;
      setBalance(null);
      setWallet(session);
      addLog({
        category: "wallet",
        title: "Created SLH-DSA-SHA2-128s account",
        detail: shortAddress(generated.address),
        status: "success",
      });

      const fund = await requestFaucet(generated.address, 10);
      if (fund.ok) {
        addLog({
          category: "wallet",
          title: "Auto-minted 10 TGR from faucet",
          hash: fund.hash,
          status: "success",
        });
      } else {
        setError(`Account created, but faucet failed: ${fund.error}`);
      }
      try {
        const nextBalance = await fetchTgrBalance(generated.address);
        if (walletRef.current?.address === generated.address) {
          setBalance(nextBalance);
        }
      } catch {
        // polling will retry
      }
    } catch (err) {
      setError(`Could not create dev account: ${errorMessage(err)}`);
    } finally {
      setBusy(null);
    }
  }, [addLog, clearMessages]);

  const startGoogleLogin = useCallback(() => {
    clearMessages();
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
      setError(
        "Google login is not configured yet. Add NEXT_PUBLIC_GOOGLE_CLIENT_ID to .env.local and restart the dev server.",
      );
      return;
    }
    try {
      const ephemeralKeyPair = EphemeralKeyPair.generate();
      const random = new Uint8Array(16);
      crypto.getRandomValues(random);
      const state = bytesToHex(random);
      sessionStorage.setItem(
        KEYLESS_EPHEMERAL_KEY,
        JSON.stringify({
          state,
          bytes: bytesToHex(ephemeralKeyPair.bcsToBytes()),
          createdAt: Date.now(),
        }),
      );
      const redirectUri = `${window.location.origin}${window.location.pathname}`;
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "id_token");
      url.searchParams.set("scope", "openid email profile");
      url.searchParams.set("nonce", ephemeralKeyPair.nonce);
      url.searchParams.set("state", state);
      window.location.assign(url.toString());
    } catch (err) {
      setError(`Could not start Google login: ${errorMessage(err)}`);
    }
  }, [clearMessages]);

  const disconnect = useCallback(() => {
    sessionStorage.removeItem(LOCAL_SESSION_KEY);
    sessionStorage.removeItem(KEYLESS_SESSION_KEY);
    sessionStorage.removeItem(KEYLESS_EPHEMERAL_KEY);
    walletRef.current = null;
    setWallet(null);
    setBalance(null);
    clearMessages();
    addLog({
      category: "wallet",
      title: "Wallet disconnected",
      status: "info",
    });
  }, [addLog, clearMessages]);

  const faucet = useCallback(
    async (amountTgr = 5) => {
      const current = walletRef.current;
      if (!current) {
        setError("Connect a wallet before requesting from the faucet.");
        return false;
      }
      clearMessages();
      try {
        const result = await requestFaucet(current.address, amountTgr);
        if (!result.ok) {
          setError(result.error ?? "Faucet request failed");
          addLog({
            category: "wallet",
            title: `Faucet +${amountTgr} TGR failed`,
            detail: result.error,
            status: "error",
          });
          return false;
        }
        addLog({
          category: "wallet",
          title: `Faucet minted +${amountTgr} TGR`,
          detail: `Balance updated · ${shortAddress(current.address)}`,
          hash: result.hash,
          status: "success",
        });
        const next = await fetchTgrBalance(current.address);
        if (walletRef.current?.address === current.address) {
          setBalance(next);
        }
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      }
    },
    [addLog, clearMessages],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      wallet,
      restoring,
      busy,
      balance,
      balanceLoading,
      maxSupply,
      circulatingSupply,
      ledger,
      networkOnline,
      networkError,
      error,
      info,
      clearMessages,
      createDevAccount,
      startGoogleLogin,
      disconnect,
      faucet,
      refreshBalance,
      addLog,
      logs,
    }),
    [
      wallet,
      restoring,
      busy,
      balance,
      balanceLoading,
      maxSupply,
      circulatingSupply,
      ledger,
      networkOnline,
      networkError,
      error,
      info,
      clearMessages,
      createDevAccount,
      startGoogleLogin,
      disconnect,
      faucet,
      refreshBalance,
      addLog,
      logs,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used inside <WalletProvider>");
  }
  return ctx;
}

/** Small helper for components that display TGR amounts. */
export function balanceLabel(octas: bigint | null): string {
  if (octas === null) return "—";
  return octasToTgr(octas);
}
