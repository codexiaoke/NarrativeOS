export const PUBLIC_PACKAGE_NAME = '@codexiaoke/narrativeos';

// SemVer precedence ignores build metadata and orders stable after prereleases.
export function parseReleaseVersion(value: string) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value);
  if (!match) throw new Error('发行版本必须是有效的 SemVer，例如 0.1.0 或 0.1.1-beta.1。');
  const core = match.slice(1, 4).map(Number), pre = match[4]?.split('.') ?? [];
  if (core.some(number => !Number.isSafeInteger(number)) || pre.some(part => /^\d+$/.test(part) && part.length > 1 && part.startsWith('0')))
    throw new Error('发行版本包含无效的数值标识。');
  return { core, pre };
}
export function compareReleaseVersions(left: string, right: string): number {
  const a = parseReleaseVersion(left), b = parseReleaseVersion(right);
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i]! > b.core[i]! ? 1 : -1;
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) return BigInt(x) > BigInt(y) ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}
export function packageArchiveName(name: string, version: string) {
  return `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`;
}
