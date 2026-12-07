import { describe, expect, it } from "vitest";
import { hasAcceptableValue, hasExactValue } from "./step-value.js";

function input(attributes: Record<string, string> = {}): HTMLInputElement {
  const element = document.createElement("input");
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.type = attributes.type ?? "text";
  document.body.append(element);
  return element;
}

describe("hasAcceptableValue", () => {
  it("rejects an empty field", () => {
    expect(hasAcceptableValue(input())).toBe(false);
  });

  it("accepts any non-empty value when the field has no constraints", () => {
    const element = input();
    element.value = "MyFarm";
    expect(hasAcceptableValue(element)).toBe(true);
  });

  it("rejects a value that violates a required field", () => {
    const element = input({ required: "" });
    element.value = "";
    expect(hasAcceptableValue(element)).toBe(false);

    element.value = "Anything";
    expect(hasAcceptableValue(element)).toBe(true);
  });

  it("rejects a value that violates the field's pattern", () => {
    const element = input({ pattern: "[0-9]+(\\.[0-9]{1,2})?" });

    element.value = "not-a-number";
    expect(hasAcceptableValue(element)).toBe(false);

    element.value = "12.50";
    expect(hasAcceptableValue(element)).toBe(true);
  });

  it("rejects a value that violates the field's type", () => {
    const element = input({ type: "email" });

    element.value = "not-an-email";
    expect(hasAcceptableValue(element)).toBe(false);

    element.value = "tester@example.com";
    expect(hasAcceptableValue(element)).toBe(true);
  });

  it("uses the selected option for a select", () => {
    const element = document.createElement("select");
    element.innerHTML = '<option value="">Choose</option><option value="ZA">South Africa</option>';
    document.body.append(element);

    expect(hasAcceptableValue(element)).toBe(false);

    element.value = "ZA";
    expect(hasAcceptableValue(element)).toBe(true);
  });

  it("tracks checkbox state instead of the value attribute", () => {
    const element = input({ type: "checkbox" });
    expect(hasAcceptableValue(element)).toBe(false);

    element.checked = true;
    expect(hasAcceptableValue(element)).toBe(true);
  });
});

describe("hasExactValue", () => {
  it("requires the exact value", () => {
    const element = input();
    element.value = "MyFarm";

    expect(hasExactValue(element, "MyFarm")).toBe(true);
    expect(hasExactValue(element, "Another farm")).toBe(false);
  });

  it("still rejects an exact value that violates the field's constraints", () => {
    const element = input({ pattern: "[0-9]+" });
    element.value = "abc";

    expect(hasExactValue(element, "abc")).toBe(false);
  });
});
