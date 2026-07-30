"use client";

import { useEffect, useRef, useState } from "react";
import {
  usePlaidLink,
  type PlaidLinkOnSuccessMetadata,
} from "react-plaid-link";
import { Building2, ChevronRight } from "lucide-react";

export function PlaidLinkButton({
  onConnected,
  onError,
}: {
  onConnected: () => void;
  onError: (message: string) => void;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [mode, setMode] = useState<"loading" | "demo" | "plaid">("loading");
  const [connecting, setConnecting] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let active = true;
    void fetch("/api/plaid/link-token", { method: "POST" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to initialize Plaid Link");
        return response.json() as Promise<{
          mode: "demo" | "plaid";
          linkToken: string | null;
        }>;
      })
      .then((payload) => {
        if (!active) return;
        setToken(payload.linkToken);
        setMode(payload.mode);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMode("demo");
        onErrorRef.current(
          error instanceof Error ? error.message : "Plaid is unavailable",
        );
      });
    return () => {
      active = false;
    };
  }, []);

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
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to connect this institution");
      }
      onConnected();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Connection failed");
    } finally {
      setConnecting(false);
    }
  }

  if (mode === "demo") return null;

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
              ? "Preparing Plaid Link…"
              : "Open Plaid Sandbox"}
        </strong>
        <small>Connect any institution from Plaid Link</small>
      </div>
      <ChevronRight size={18} />
    </button>
  );
}
