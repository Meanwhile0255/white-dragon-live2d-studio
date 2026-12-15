/** Accept the service root and a pasted OpenAI-compatible speech URL. Never resolve against Studio. */
export function speechEndpoint(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) return null;
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/audio/speech') ? path : path + '/audio/speech';
    return url.href;
  } catch {
    return null;
  }
}

export function speechEndpointChanged(previous: string, next: string): boolean {
  if (previous === next) return false;
  const before = speechEndpoint(previous);
  return !before || before !== speechEndpoint(next);
}
