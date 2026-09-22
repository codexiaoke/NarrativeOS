import ts from 'typescript';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, relative, dirname } from 'node:path';
const root = process.cwd();
const allowed: Record<string, string[]> = { contracts: [], core: ['contracts'], adapters: ['contracts', 'core'], server: ['contracts', 'core', 'adapters'], cli: ['contracts', 'core', 'adapters', 'server'], web: ['contracts'] };
const manifests = new Map<string, { directory: string; exports: Record<string, string> }>();
for (const parent of ['apps', 'packages']) {
  for (const name of await readdir(parent)) {
    const directory = resolve(parent, name);
    const manifest = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8'));
    manifests.set(manifest.name, { directory, exports: manifest.exports ?? {} });
  }
}
async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.filter(e => !['node_modules', 'dist'].includes(e.name)).map(e => e.isDirectory() ? files(resolve(directory, e.name)) : /\.tsx?$/.test(e.name) ? [resolve(directory, e.name)] : []))).flat();
}
const failures: string[] = [];
for (const [name, manifest] of manifests) {
  const owner = name.split('/')[1]!;
  for (const file of await files(resolve(manifest.directory, 'src'))) {
    const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function check(specifier: string) {
      const report = (message: string) => failures.push(`${relative(root, file)}: ${message}: ${specifier}`);
      if (specifier.startsWith('.')) {
        const target = relative(manifest.directory, resolve(dirname(file), specifier));
        if (target.startsWith('../')) report('跨包相对导入');
        return;
      }
      if (specifier.startsWith('@narrativeos/')) {
        const [scope, target, ...subpath] = specifier.split('/');
        const entry = manifests.get(`${scope}/${target}`);
        if (!entry || !entry.exports[`./${subpath.join('/')}`]) report('未公开的包入口');
        if (target !== owner && !allowed[owner]?.includes(target!)) report('依赖方向错误');
        if (owner === 'server' && target === 'adapters' && !file.endsWith('/src/bootstrap.ts')) report('仅 bootstrap 可引用具体适配器');
      } else if (owner === 'contracts' && !specifier.startsWith('@sinclair/typebox')) report('契约依赖必须保持纯净');
      else if (owner === 'core') report('核心禁止直接依赖运行时与供应商');
    }
    function visit(node: ts.Node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) check(node.moduleSpecifier.text);
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')) {
        if (node.arguments[0] && ts.isStringLiteral(node.arguments[0])) check(node.arguments[0].text);
        else failures.push(`${relative(root, file)}: 不允许非静态模块导入`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
}
if (failures.length) throw new Error(failures.join('\n'));
console.log('包公开入口与依赖方向检查通过。');
