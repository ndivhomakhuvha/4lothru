import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPlausibleHealedTarget, resolveTarget } from "./target-resolver.js";

describe("resolveTarget", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("finds an element by testId", () => {
    document.body.innerHTML = `<button data-testid="submit-payment">Submit</button>`;
    const { element, attempts } = resolveTarget({ testId: "submit-payment" });
    expect(element).not.toBeNull();
    expect(element?.tagName).toBe("BUTTON");
    expect(attempts[0]?.strategy).toBe("testId");
  });

  it("finds a button by role and accessible name", () => {
    document.body.innerHTML = `<button>Submit Payment</button>`;
    const { element } = resolveTarget({ role: "button", name: "Submit Payment" });
    expect(element?.textContent).toBe("Submit Payment");
  });

  it("finds an input via its associated label", () => {
    document.body.innerHTML = `
      <label for="amount">Amount</label>
      <input id="amount" type="text" />
    `;
    const { element } = resolveTarget({ label: "Amount" });
    expect(element?.tagName).toBe("INPUT");
  });

  it("finds an input nested inside its label", () => {
    document.body.innerHTML = `<label>Amount <input type="text" /></label>`;
    const { element } = resolveTarget({ label: "Amount" });
    expect(element?.tagName).toBe("INPUT");
  });

  it("finds an element by visible text", () => {
    document.body.innerHTML = `<div><span>Beneficiary</span></div>`;
    const { element } = resolveTarget({ text: "Beneficiary" });
    expect(element?.textContent).toBe("Beneficiary");
  });

  it("finds an element by CSS selector", () => {
    document.body.innerHTML = `<div id="submit-payment"></div>`;
    const { element } = resolveTarget({ selector: "#submit-payment" });
    expect(element?.id).toBe("submit-payment");
  });

  it("falls back to the next strategy when the first one fails", () => {
    document.body.innerHTML = `<div id="submit-payment">Submit</div>`;
    const { element, attempts } = resolveTarget({ testId: "does-not-exist", selector: "#submit-payment" });
    expect(element?.id).toBe("submit-payment");
    expect(attempts.map((a) => a.strategy)).toEqual(["testId", "selector"]);
  });

  it("returns diagnostics with no element when nothing matches", () => {
    const { element, attempts } = resolveTarget({ testId: "missing" });
    expect(element).toBeNull();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.found).toBe(false);
  });

  it("self-heals when a label changes slightly", () => {
    document.body.innerHTML = `
      <label for="amount">Payment amount</label>
      <input id="amount" />
    `;
    const result = resolveTarget({ label: "Amount", fingerprint: { tag: "input", id: "amount" } }, { action: "input" });
    expect(result.element?.id).toBe("amount");
    expect(result.healed).toBe(true);
    expect(result.healedTarget).toMatchObject({ label: "Payment amount" });
  });

  it("self-heals when a test id is renamed", () => {
    document.body.innerHTML = `<button data-testid="submit-payment-v2">Submit payment</button>`;
    const result = resolveTarget(
      { testId: "submit-payment", fingerprint: { tag: "button", role: "button", text: "Submit payment" } },
      { action: "click" },
    );
    expect(result.element?.textContent).toBe("Submit payment");
    expect(result.healed).toBe(true);
  });

  it("does not heal to an unrelated header button while the target is missing", () => {
    document.body.innerHTML = `
      <header><button class="profile" aria-label="Open profile menu">Farm</button></header>
      <main><p>Loading farms…</p></main>
    `;
    const result = resolveTarget(
      {
        role: "button",
        name: "Open farm",
        fingerprint: {
          tag: "button",
          role: "button",
          text: "Open farm",
          path: "section > div > article:nth-of-type(1) > browz-button > button",
        },
      },
      { action: "click" },
    );
    expect(result.element).toBeNull();
    expect(result.healed).toBe(false);
  });

  it("does not heal to other farm-related controls while the target is missing", () => {
    document.body.innerHTML = `
      <header><browz-button><button type="button">Add Farm</button></browz-button></header>
      <section><article><button aria-label="Delete farm">x</button></article></section>
    `;
    const result = resolveTarget(
      {
        role: "button",
        name: "Open farm",
        fingerprint: { tag: "button", role: "button", text: "Open farm" },
      },
      { action: "click" },
    );
    expect(result.element).toBeNull();
    expect(result.healed).toBe(false);
  });

  it("still heals a renamed button when the label meaningfully matches", () => {
    document.body.innerHTML = `<button>View farm</button>`;
    const result = resolveTarget(
      {
        role: "button",
        name: "Open farm",
        fingerprint: { tag: "button", role: "button", text: "Open farm" },
      },
      { action: "click" },
    );
    expect(result.element?.textContent).toBe("View farm");
    expect(result.healed).toBe(true);
  });

  it("heals to the matching control once it is rendered", () => {
    document.body.innerHTML = `
      <header><button class="profile" aria-label="Open profile menu">Account</button></header>
      <main><browz-button><button type="button">Open farm</button></browz-button></main>
    `;
    const result = resolveTarget(
      {
        role: "button",
        name: "Open farm",
        fingerprint: { tag: "button", role: "button", text: "Open farm" },
      },
      { action: "click" },
    );
    expect(result.element?.textContent).toBe("Open farm");
    expect(result.healed).toBe(false);
  });

  it("rejects stale learned targets that point at a different control", () => {
    const original = { role: "button", name: "Open farm" };
    const stale = { role: "button", name: "Open profile menu" };
    const renamed = { role: "button", name: "View farm" };
    expect(isPlausibleHealedTarget(original, stale)).toBe(false);
    expect(isPlausibleHealedTarget(original, renamed)).toBe(true);
  });

  it("still reports a missing element when nothing is similar", () => {
    document.body.innerHTML = `<nav><a href="/">Dashboard</a></nav>`;
    const result = resolveTarget({ text: "Payment successful" }, { action: "verify" });
    expect(result.element).toBeNull();
    expect(result.healed).toBe(false);
  });
});
