import type messages from "../public/_locales/en/messages.json";

// The browser selects the UI locale and falls back to default_locale.
export function t(key: keyof typeof messages, ...values: string[]): string {
  return browser.i18n.getMessage(key, values);
}
