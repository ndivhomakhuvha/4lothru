import { afterEach, describe, expect, it } from "vitest";
import { parseGuideYaml } from "../../guide-schema/src/index.js";
import { startRecording } from "./recorder.js";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("startRecording", () => {
  it("records supported controls and exports schema-valid YAML", () => {
    document.body.innerHTML = `
      <button data-testid="save">Save</button>
      <label for="amount">Amount</label>
      <input id="amount" />
      <select aria-label="Country">
        <option value="ZA">South Africa</option>
      </select>
      <input type="password" />
      <button data-trail-recorder-ignore>Recorder controls</button>
    `;

    const handle = startRecording({
      id: "PAY-RECORDED",
      title: "Recorded payment",
      application: "demo-bank",
      release: "2026.08.26",
      startUrl: "http://localhost:3001/payments/new",
    });

    document.querySelector<HTMLButtonElement>("[data-testid=save]")!.click();
    const input = document.querySelector<HTMLInputElement>("#amount")!;
    input.value = "1000";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const select = document.querySelector<HTMLSelectElement>("select")!;
    select.value = "ZA";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const password = document.querySelector<HTMLInputElement>('input[type="password"]')!;
    password.value = "secret";
    password.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLButtonElement>("[data-trail-recorder-ignore]")!.click();

    const recording = handle.stop();
    expect(recording.steps).toHaveLength(3);
    expect(recording.steps[0]).toMatchObject({
      action: "click",
      target: { testId: "save" },
    });
    expect(recording.steps[1]).toMatchObject({
      action: "input",
      target: { label: "Amount" },
      value: "1000",
    });
    expect(recording.steps[2]).toMatchObject({
      action: "select",
      target: { role: "combobox", name: "Country" },
      value: "ZA",
    });

    const result = parseGuideYaml(handle.toYaml());
    expect(result.success).toBe(true);
    if (result.success) expect(result.guide).toMatchObject({ id: "PAY-RECORDED", steps: recording.steps });
  });

  it("stops capturing events after stop", () => {
    document.body.innerHTML = `<button data-testid="save">Save</button>`;
    const handle = startRecording({
      id: "RECORDED",
      title: "Recorded",
      application: "demo",
      release: "2026.08.26",
    });

    handle.stop();
    document.querySelector("button")!.click();
    expect(handle.recording.steps).toHaveLength(0);
  });
});
