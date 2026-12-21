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

  it("captures clicks on SVG icons nested inside buttons", () => {
    document.body.innerHTML = `
      <button data-testid="icon-action" aria-label="Add animal">
        <browz-icon><svg><path d="M0 0"></path></svg></browz-icon>
      </button>
    `;
    const handle = startRecording({
      id: "RECORDED",
      title: "Recorded",
      application: "browz",
      release: "2026.08.26",
    });

    const path = document.querySelector("path")!;
    path.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

    expect(handle.recording.steps).toHaveLength(1);
    expect(handle.recording.steps[0]).toMatchObject({
      action: "click",
      target: { testId: "icon-action" },
    });
    handle.stop();
  });

  it("captures clicks on custom role=button elements and their children", () => {
    document.body.innerHTML = `
      <div role="button" aria-label="Open menu"><span>Menu</span></div>
    `;
    const handle = startRecording({
      id: "RECORDED",
      title: "Recorded",
      application: "browz",
      release: "2026.08.26",
    });

    document.querySelector("span")!.click();

    expect(handle.recording.steps).toHaveLength(1);
    expect(handle.recording.steps[0]).toMatchObject({
      action: "click",
      target: { role: "button" },
    });
    handle.stop();
  });

  it("captures clicks on non-semantic click targets instead of dropping them", () => {
    document.body.innerHTML = `<div class="card"><span>Open details</span></div>`;
    const handle = startRecording({
      id: "RECORDED",
      title: "Recorded",
      application: "browz",
      release: "2026.08.26",
    });

    document.querySelector("span")!.click();

    expect(handle.recording.steps).toHaveLength(1);
    expect(handle.recording.steps[0]).toMatchObject({
      action: "click",
      target: { text: "Open details" },
    });
    handle.stop();
  });

  it("ignores recorder toolbar clicks and does not add a click step for inputs", () => {
    document.body.innerHTML = `
      <div class="tg-recorder-bar" data-trail-recorder-ignore>
        <button><span>Stop</span></button>
      </div>
      <input aria-label="Amount" />
    `;
    const handle = startRecording({
      id: "RECORDED",
      title: "Recorded",
      application: "browz",
      release: "2026.08.26",
    });

    document.querySelector(".tg-recorder-bar span")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    document.querySelector("input")!.click();

    expect(handle.recording.steps).toHaveLength(0);
    handle.stop();
  });
});
