const SETTINGS_KEY = "4lothru:settings";

export interface ViewerSettings {
  recordingEnabled: boolean;
}

// Evidence screenshots are captured by default; testers can opt out here.
const DEFAULT_SETTINGS: ViewerSettings = { recordingEnabled: true };

export function loadSettings(): ViewerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ViewerSettings>;
    return { recordingEnabled: parsed.recordingEnabled !== false };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ViewerSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
