import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../public/_locales/en/messages.json";
import hi from "../../public/_locales/hi/messages.json";
import { t } from "../i18n";

describe("extension messages", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("passes substitutions to the browser in order", () => {
    const getMessage = vi.fn().mockReturnValue("translated");
    vi.stubGlobal("browser", { i18n: { getMessage } });
    expect(t("settingsPasskeyTimes", "yesterday", "today")).toBe("translated");
    expect(getMessage).toHaveBeenCalledWith("settingsPasskeyTimes", ["yesterday", "today"]);
  });

  it("keeps Hindi keys and placeholder bindings in sync with English", () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      const source = en[key];
      const placeholders = "placeholders" in source ? source.placeholders : {};
      for (const entry of [source, hi[key]]) {
        expect(entry.message.trim(), key).not.toBe("");
        expect("placeholders" in entry ? entry.placeholders : {}, key).toEqual(placeholders);
        const names = Array.from(entry.message.matchAll(/\$\w+\$/g), (m) => m[0].slice(1, -1).toLowerCase());
        expect(names.sort(), key).toEqual(Object.keys(placeholders).sort());
      }
    }
  });
});
