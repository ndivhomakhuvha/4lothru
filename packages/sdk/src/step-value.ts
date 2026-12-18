type ValueElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isValueElement(element: HTMLElement): element is ValueElement {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

/**
 * `validity.valid` covers `required`, `pattern`, `type`, `min`/`max`, and custom
 * validity without firing the `invalid` events that `checkValidity()` emits.
 */
function satisfiesConstraints(element: ValueElement): boolean {
  return !element.willValidate || element.validity.valid;
}

function isCheckedToggle(element: ValueElement): element is HTMLInputElement {
  return element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio");
}

/**
 * Checks whether a form control currently holds a value that its own
 * constraints accept. Guides describe the expected value in their instruction,
 * but testers may enter any value the field allows, so an exact match with the
 * guide's `value` is not required.
 */
export function hasAcceptableValue(element: HTMLElement): boolean {
  if (!isValueElement(element)) return false;

  // A checkbox or radio's `value` is unrelated to whether it is selected.
  if (isCheckedToggle(element)) return element.checked && satisfiesConstraints(element);

  if (element.value.trim().length === 0) return false;

  return satisfiesConstraints(element);
}

/**
 * Strict variant for guides that must observe one specific entry, e.g. a test
 * that asserts a fixed amount was submitted. The value still has to satisfy the
 * control's own constraints, so a stale guide value cannot bypass app validation.
 */
export function hasExactValue(element: HTMLElement, expected: string): boolean {
  if (!isValueElement(element)) return false;

  if (isCheckedToggle(element)) return element.checked && satisfiesConstraints(element);

  if (element.value !== expected) return false;

  return satisfiesConstraints(element);
}
