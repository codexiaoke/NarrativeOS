export function assertAllowedLoopbackBaseUrl(value: string): void {
  const url = new URL(value);
  const isLoopback =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'http:' || !isLoopback || url.username !== '' || url.password !== '') {
    throw new Error('Agent provider must be an unauthenticated HTTP loopback endpoint.');
  }
}
