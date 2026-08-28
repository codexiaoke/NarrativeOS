export function isTrustedRendererNavigation(
  candidateUrl: string,
  rendererEntryUrl: string,
): boolean {
  try {
    const candidate = new URL(candidateUrl);
    const trusted = new URL(rendererEntryUrl);

    if (trusted.protocol === 'file:') {
      return candidate.protocol === 'file:' && candidate.pathname === trusted.pathname;
    }

    return candidate.origin === trusted.origin;
  } catch {
    return false;
  }
}
