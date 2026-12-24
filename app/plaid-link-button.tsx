"use client";

import { useCallback, useEffect, useState } from "react";
import {
  usePlaidLink,
  type PlaidLinkOnSuccessMetadata,
} from "react-plaid-link";
import { Building2, ChevronRight, KeyRound } from "lucide-react";

async function requestLinkToken(accountId?: string) {
  const response = await fetch("/api/plaid/link-token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accountId }),
  });
  const payload = (await response.json()) as {
    mode?: "demo" | "plaid";
    linkToken?: string | null;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error ?? "Unable to reach Plaid");
  }
  return payload;
}

export function PlaidLinkButton({
  realBanks,
  onConnected,
  onError,
}: {
  realBanks: boolean;
  onConnected: (historyPending: boolean) => void;
  onError: (message: string) => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [mode, setMode] = useState<"loading" | "demo" | "plaid" | "error">(
    "loading",
  );
  const [problem, setProblem] = useState("");
  const [connecting, setConnecting] = useState(false);

  const start = useCallback(
    () =>
      requestLinkToken()
        .then((payload) => {
          setToken(payload.linkToken ?? null);
          setMode(payload.mode ?? "demo");
        })
        .catch((error: unknown) => {
          setProblem(
            error instanceof Error ? error.message : "Unable to reach Plaid",
          );
          setMode("error");
        }),
    [],
  );

  useEffect(() => {
    void start();
  }, [start]);

  const { open, ready } = usePlaidLink({
    token,
    onSuccess: (publicToken, metadata) => {
      if (!publicToken) return;
      void exchangeToken(publicToken, metadata);
    },
    onExit: (error) => {
      if (error) onError(error.display_message ?? error.error_message);
    },
  });

  async function exchangeToken(
    publicToken: string,
    metadata: PlaidLinkOnSuccessMetadata,
  ) {
    setConnecting(true);
    try {
      const response = await fetch("/api/plaid/exchange", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publicToken,
          institution: metadata.institution
            ? {
                id: metadata.institution.institution_id,
                name: metadata.institution.name,
              }
            : undefined,
          accounts: metadata.accounts.map(({ name, mask }) => ({ name, mask })),
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        historyPending?: boolean;
      };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to connect this institution");
      }
      onConnected(payload.historyPending ?? false);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Connection failed");
    } finally {
      setConnecting(false);
    }
  }

  if (mode === "demo") return null;

  if (mode === "error") {
    return (
      <button
        type="button"
        onClick={() => {
          setMode("loading");
          void start();
        }}
      >
        <span style={{ background: "#151918" }}>
          <Building2 size={19} />
        </span>
        <div>
          <strong>Couldn&apos;t start Plaid. Try again</strong>
          <small>{problem}</small>
        </div>
        <ChevronRight size={18} />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={!ready || connecting || mode === "loading"}
      onClick={() => open()}
    >
      <span style={{ background: "#151918" }}>
        <Building2 size={19} />
      </span>
      <div>
        <strong>
          {connecting
            ? "Importing transactions…"
            : mode === "loading"
              ? "Preparing Plaid…"
              : realBanks
                ? "Choose your bank"
                : "Open Plaid Sandbox"}
        </strong>
        <small>
          {realBanks
            ? "Sign in through Plaid's secure window"
            : "Connect any institution from Plaid Link"}
        </small>
      </div>
      <ChevronRight size={18} />
    </button>
  );
}

/** Reopens Plaid for a bank that wants the user to sign in again. */
export function PlaidReconnectButton({
  accountId,
  institution,
  onReconnected,
  onError,
}: {
  accountId: string;
  institution: string;
  onReconnected: () => void;
  onError: (message: string) => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const { open, ready } = usePlaidLink({
    token,
    onSuccess: () => {
      setToken(null);
      onReconnected();
    },
    onExit: (error) => {
      setToken(null);
      if (error) onError(error.display_message ?? error.error_message);
    },
  });

  // Link can only open once it has loaded the token requested by the click.
  useEffect(() => {
    if (token && ready) open();
  }, [token, ready, open]);

  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    try {
      const payload = await requestLinkToken(accountId);
      if (!payload.linkToken) throw new Error("Unable to reach Plaid");
      setToken(payload.linkToken);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to reach Plaid");
    } finally {
      setStarting(false);
    }
  }

  return (
    <button
      type="button"
      className="btn btn-primary btn-sm"
      aria-label={`Reconnect ${institution}`}
      disabled={starting || token !== null}
      onClick={() => void start()}
    >
      <KeyRound size={15} aria-hidden="true" />{" "}
      {starting || token !== null ? "Opening…" : "Reconnect"}
    </button>
  );
}
