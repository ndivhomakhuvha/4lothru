import { useEffect, useState } from "react";
import { loadBilling, openBillingPortal, startCheckout, type BillingStatus } from "../cloud";

export default function BillingPage() {
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("checkout") === "success") setNotice("Checkout complete. Your plan will update once Stripe confirms the subscription.");
    if (params.get("checkout") === "cancel") setNotice("Checkout was cancelled.");

    void loadBilling()
      .then(setBilling)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load billing."));
  }, []);

  async function checkout(plan: "team" | "enterprise") {
    setBusy(plan);
    setError("");
    try {
      window.location.assign(await startCheckout(plan));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
      setBusy("");
    }
  }

  async function portal() {
    setBusy("portal");
    setError("");
    try {
      window.location.assign(await openBillingPortal());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the billing portal.");
      setBusy("");
    }
  }

  if (error && !billing) return <p className="form-error">{error}</p>;
  if (!billing) return <p className="hint">Loading billing…</p>;

  return (
    <div className="billing-page">
      <div className="catalog-header">
        <div>
          <p className="eyebrow">Billing</p>
          <h1>{billing.plan.name} plan</h1>
          <p className="hint">
            {billing.plan.description} · {billing.plan.retentionDays}-day run history
            {billing.plan.maxMembers === null ? " · unlimited members" : ` · up to ${billing.plan.maxMembers} members`}
          </p>
        </div>
      </div>

      {notice ? <div className="notice notice-superseded">{notice}</div> : null}
      {error ? <p className="form-error">{error}</p> : null}

      <div className="usage-list">
        <div className="usage-item">
          <strong>{billing.usage.members}</strong>
          <span>members</span>
        </div>
        <div className="usage-item">
          <strong>{billing.usage.guides}</strong>
          <span>hosted guides</span>
        </div>
        <div className="usage-item">
          <strong>{billing.usage.runs}</strong>
          <span>runs retained</span>
        </div>
        <div className="usage-item">
          <strong>{billing.subscriptionStatus}</strong>
          <span>subscription</span>
        </div>
      </div>

      {!billing.configured ? (
        <div className="notice notice-archived">
          Billing is not configured on this deployment. Set <code>STRIPE_SECRET_KEY</code>,{" "}
          <code>STRIPE_PRICE_TEAM</code>, and <code>STRIPE_WEBHOOK_SECRET</code> on the cloud API.
        </div>
      ) : null}

      <div className="plan-grid">
        {billing.plans.map((plan) => {
          const current = plan.id === billing.plan.id;
          return (
            <div key={plan.id} className={`plan-card${current ? " plan-current" : ""}`}>
              <h2>{plan.name}</h2>
              <p className="plan-price">{plan.priceLabel}</p>
              <p className="hint">{plan.description}</p>
              <ul>
                <li>{plan.retentionDays}-day run history</li>
                <li>{plan.maxGuides === null ? "Unlimited hosted guides" : `${plan.maxGuides} hosted guides`}</li>
                <li>{plan.maxMembers === null ? "Unlimited members" : `${plan.maxMembers} members`}</li>
                <li>{plan.scheduledChecks ? "Scheduled health checks" : "Local checks only"}</li>
              </ul>
              {current ? (
                <span className="status-badge status-superseded">current</span>
              ) : plan.id === "free" ? (
                <span className="hint">Included</span>
              ) : plan.id === "enterprise" ? (
                <span className="hint">Contact sales</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!billing.configured || busy !== ""}
                  onClick={() => void checkout(plan.id as "team" | "enterprise")}
                >
                  {busy === plan.id ? "Opening…" : `Upgrade to ${plan.name}`}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {billing.subscriptionStatus !== "inactive" ? (
        <button type="button" className="link-button" disabled={busy !== ""} onClick={() => void portal()}>
          Manage subscription and invoices
        </button>
      ) : null}
    </div>
  );
}
