export function buildApproveUrl(base: string, challengeId?: string): string {
  const path = `${base}/cards/approve`;
  return challengeId ? `${path}?challenge=${encodeURIComponent(challengeId)}` : path;
}
