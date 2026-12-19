import { describe, expect, it } from "vitest";
import { buildApproveUrl } from "../approveUrl";

const BASE = "https://furlpay.com";

describe("buildApproveUrl", () => {
  it("opens the bare approve page without a challenge id", () => {
    expect(buildApproveUrl(BASE)).toBe("https://furlpay.com/cards/approve");
  });

  it("keeps a well-formed challenge id intact", () => {
    expect(buildApproveUrl(BASE, "chal_abc123")).toBe("https://furlpay.com/cards/approve?challenge=chal_abc123");
  });

  it.each(["chal_a&b", "chal_a#b", "chal_a=b", "chal_a b", "chal_a+b", "chal_a%2Fb", "chal_a/b?c=d"])(
    "percent-encodes %s so the challenge parameter survives the round trip",
    (challengeId) => {
      const url = new URL(buildApproveUrl(BASE, challengeId));
      expect(url.pathname).toBe("/cards/approve");
      expect(url.searchParams.get("challenge")).toBe(challengeId);
      expect([...url.searchParams.keys()]).toEqual(["challenge"]);
    },
  );
});
