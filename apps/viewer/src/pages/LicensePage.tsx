import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { loadViewerAppConfig } from "../app-config";

interface LicensePlan {
  plan: string;
  amount: string | null;
  amountMinor: number;
  currency: string;
  durationDays: number;
  configured: boolean;
}

interface LicenseOrder {
  reference: string;
  status: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | string;
  plan: string;
  amountMinor: number;
  currency: string;
  organization: string | null;
  licenseId: string | null;
  licenseKey: string | null;
  paidAt: string | null;
  expiresAt: string | null;
}

function formatMoney(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function planLabel(plan: string): string {
  if (plan === "4lothru-annual") return "4lothru annual commercial license";
  return plan.replace(/[-_]+/g, " ");
}

export default function LicensePage() {
  const location = useLocation();
  const reference = useMemo(() => new URLSearchParams(location.search).get("reference"), [location.search]);
  const [apiBase, setApiBase] = useState<string | null | undefined>(undefined);
  const [plan, setPlan] = useState<LicensePlan | null>(null);
  const [order, setOrder] = useState<LicenseOrder | null>(null);
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pollTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadViewerAppConfig()
      .then((config) => {
        if (cancelled) return;
        setApiBase(config.licenseApiBaseUrl ?? config.shortLinkApiBaseUrl);
      })
      .catch(() => {
        if (!cancelled) setApiBase(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!apiBase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetch(`${apiBase}/license/plan`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load license pricing (${response.status}).`);
        return (await response.json()) as LicensePlan;
      })
      .then((loaded) => {
        if (!cancelled) setPlan(loaded);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load license pricing.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase]);

  const loadOrder = useCallback(
    async (orderReference: string) => {
      if (!apiBase) return;
      const response = await fetch(`${apiBase}/license/orders/${encodeURIComponent(orderReference)}`);
      if (!response.ok) throw new Error(`Could not load license order (${response.status}).`);
      const loaded = (await response.json()) as LicenseOrder;
      setOrder(loaded);
      if (loaded.status !== "PENDING") {
        if (pollTimer.current !== null) {
          window.clearInterval(pollTimer.current);
          pollTimer.current = null;
        }
      }
    },
    [apiBase],
  );

  useEffect(() => {
    if (!apiBase || !reference) return;
    let cancelled = false;
    const refresh = () => {
      void loadOrder(reference).catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load license order.");
      });
    };
    refresh();
    pollTimer.current = window.setInterval(refresh, 3000);
    return () => {
      cancelled = true;
      if (pollTimer.current !== null) {
        window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    };
  }, [apiBase, reference, loadOrder]);

  async function startCheckout(event: FormEvent) {
    event.preventDefault();
    if (!apiBase) return;
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      const response = await fetch(`${apiBase}/license/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, organization }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        authorizationUrl?: string;
        reference?: string;
        error?: string;
        message?: string;
      };
      if (!response.ok || !body.authorizationUrl) {
        throw new Error(body.error || body.message || `Could not start checkout (${response.status}).`);
      }
      window.location.assign(body.authorizationUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
      setSubmitting(false);
    }
  }

  async function copyLicense() {
    if (!order?.licenseKey) return;
    try {
      await navigator.clipboard.writeText(order.licenseKey);
      setNotice("License key copied.");
    } catch {
      window.prompt("Copy your license key", order.licenseKey);
    }
  }

  function downloadLicense() {
    if (!order?.licenseKey) return;
    const blob = new Blob([order.licenseKey, "\n"], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `4lothru-license-${order.licenseId ?? order.reference}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <div>
          <Link className="back-link" to="/">← Back to viewer</Link>
          <p className="eyebrow">Commercial license</p>
          <h1>4lothru for teams</h1>
          <p className="hint">
            Enable server-backed evidence storage for your own infrastructure while keeping the browser-local
            viewer free for general users.
          </p>
        </div>
      </header>

      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <div className="notice notice-superseded">{notice}</div> : null}

      {loading ? <p className="hint">Loading license options…</p> : null}

      {!loading && apiBase === null ? (
        <div className="notice notice-superseded">
          License purchasing is not configured for this deployment. Set <code>licenseApiBaseUrl</code> in{" "}
          <code>4lothru.config.json</code>.
        </div>
      ) : null}

      {reference ? (
        <section className="guide-card">
          <h2>License order</h2>
          {!order ? <p className="hint">Checking payment status…</p> : null}
          {order ? (
            <>
              <p className="hint">
                Reference: <code>{order.reference}</code>
              </p>
              {order.status === "PAID" && order.licenseKey ? (
                <>
                  <div className="notice notice-superseded">
                    Payment confirmed. Your license is valid until{" "}
                    {order.expiresAt ? new Date(order.expiresAt).toLocaleDateString() : "the end of the term"}.
                  </div>
                  <p className="hint">
                    Keep this key private and add it to your self-hosted 4lothru deployment to enable the licensed
                    server features.
                  </p>
                  <textarea className="editor-textarea" readOnly value={order.licenseKey} aria-label="License key" />
                  <div className="evidence-actions">
                    <button type="button" className="btn btn-primary" onClick={() => void copyLicense()}>
                      Copy license key
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={downloadLicense}>
                      Download license file
                    </button>
                  </div>
                </>
              ) : order.status === "FAILED" || order.status === "REFUNDED" ? (
                <div className="notice notice-superseded">
                  This payment was not completed. <Link to="/license">Start a new checkout</Link>.
                </div>
              ) : (
                <p className="hint">Waiting for Paystack to confirm your payment…</p>
              )}
            </>
          ) : null}
        </section>
      ) : plan?.configured ? (
        <section className="guide-card">
          <h2>{planLabel(plan.plan)}</h2>
          <p>
            <strong>{formatMoney(plan.amountMinor, plan.currency)}</strong> per year · {plan.durationDays} days
          </p>
          <p className="hint">
            Includes server-backed evidence storage, shared team evidence, and short evidence links for deployment
            on your own infrastructure.
          </p>
          <form className="record-form" onSubmit={(event) => void startCheckout(event)}>
            <label className="record-field">
              Email for the license
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                disabled={submitting}
              />
            </label>
            <label className="record-field">
              Organisation / farm name
              <input
                value={organization}
                onChange={(event) => setOrganization(event.target.value)}
                placeholder="Acme Farms"
                disabled={submitting}
              />
            </label>
            <div className="record-field record-field-wide">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? "Redirecting to Paystack…" : "Buy annual license with Paystack"}
              </button>
            </div>
          </form>
        </section>
      ) : plan && !plan.configured ? (
        <div className="notice notice-superseded">
          License checkout is not configured yet. Set <code>BROWZ_LICENSE_PRICE_ZAR</code> and{" "}
          <code>BROWZ_LICENSE_SIGNING_PRIVATE_KEY</code> in the deployment environment.
        </div>
      ) : null}
    </div>
  );
}
