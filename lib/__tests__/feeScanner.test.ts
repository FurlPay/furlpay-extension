import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fees", () => import("../fees"));

describe("fee scanner checkout detection", () => {
  let scan: () => void;
  const querySelector = vi.fn();
  const get = vi.fn();

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("defineContentScript", (script: { main: () => void }) => {
      scan = script.main;
      return script;
    });
    vi.stubGlobal("location", new URL("https://shop.example/kasse/"));
    vi.stubGlobal("document", { title: "Kasse", querySelector });
    // Stop at the existing dismissal gate, before total detection or rendering.
    get.mockResolvedValue({ feeScannerDismissed: { "shop.example": Date.now() } });
    vi.stubGlobal("browser", { storage: { local: { get } } });
    await import("../../entrypoints/fee-scanner.content");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it.each(["form.checkout.woocommerce-checkout", "form.wc-block-checkout__form"])(
    "checks dismissal on a localized checkout with %s",
    (form) => {
      querySelector.mockImplementation((selector: string) => selector.split(/,\s*/).includes(form) ? {} : null);
      scan();
      expect(get).toHaveBeenCalledWith("feeScannerDismissed");
    },
  );

  it("skips ordinary pages without checkout forms", () => {
    querySelector.mockReturnValue(null);
    scan();
    expect(get).not.toHaveBeenCalled();
  });

  it("keeps the fast path for an existing checkout hint", () => {
    document.title = "Checkout";
    scan();
    expect(querySelector).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith("feeScannerDismissed");
  });
});
