const SETTINGS_KEY = "4lothru:settings";

export interface ViewerSettings {
  recordingEnabled: boolean;
}

const DEFAULT_SETTINGS: ViewerSettings = { recordingEnabled: false };

export function loadSettings(): ViewerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ViewerSettings>;
    return { recordingEnabled: parsed.recordingEnabled === true };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ViewerSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
