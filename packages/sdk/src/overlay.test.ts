import { afterEach, describe, expect, it } from "vitest";
import { Overlay } from "./overlay.js";

const callbacks = {
  onNext: () => {},
  onBack: () => {},
  onExit: () => {},
  onRetry: () => {},
};

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.overflow = "";
});

describe("Overlay", () => {
  it("restores focus to the element focused before it opened", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();

    const overlay = new Overlay(callbacks);
    overlay.destroy();

    expect(document.activeElement).toBe(trigger);
  });

  it("calls onEscape instead of onExit when Escape is pressed", () => {
    let escaped = 0;
    let exited = 0;
    const overlay = new Overlay({
      ...callbacks,
      onExit: () => { exited += 1; },
      onEscape: () => { escaped += 1; },
    });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(escaped).toBe(1);
    expect(exited).toBe(0);
    overlay.destroy();
  });

  it("falls back to onExit for Escape when onEscape is not provided", () => {
    let exited = 0;
    const overlay = new Overlay({ ...callbacks, onExit: () => { exited += 1; } });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(exited).toBe(1);
    overlay.destroy();
  });

  it("offers a start-over action when the target is missing", () => {
    let restarted = 0;
    const overlay = new Overlay({ ...callbacks, onRestart: () => { restarted += 1; } });
    overlay.renderError({
      title: "Target Not Found",
      message: "The element could not be located.",
      showRetry: true,
      showRestart: true,
    });

    document.querySelector<HTMLButtonElement>(".tg-start-over-btn")!.click();
    expect(restarted).toBe(1);
    overlay.destroy();
  });
});
