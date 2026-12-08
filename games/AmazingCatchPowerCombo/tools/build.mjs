import { build as buildClient } from 'vite';
import { build as bundle } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const clientOutput = path.resolve(root, 'dist/client');
if (!clientOutput.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error('Client output escaped its game package.');
const clientBuild = await buildClient({ configFile: path.join(root, 'client/vite.config.mjs') });
await mkdir(path.join(root, 'dist/server'), { recursive: true });
const serverBuild = await bundle({
  entryPoints: [path.join(root, 'server/index.mjs')],
  outfile: path.join(root, 'dist/server/power-combo.mjs'),
  platform: 'node', format: 'esm', target: 'node22', bundle: true,
  sourcemap: true, logLevel: 'info', metafile: true,
});
await writeFile(path.join(root, 'dist/server/package.json'), `${JSON.stringify({
  name: 'amazing-catch-power-combo-server', version: '1.0.0', type: 'module',
  exports: './power-combo.mjs', engines: { node: '>=22.12.0' },
}, null, 2)}\n`);

function packageInputs(ids) {
  return [...new Set(ids.filter(id => !id.startsWith('\0')).map(id => id.split('?')[0])
    .filter(id => path.isAbsolute(id)))].map(id => {
      const relative = path.relative(root, id);
      if (relative.startsWith(`..${path.sep}`) && !id.split(path.sep).includes('node_modules')) {
        throw new Error(`Game build imported implementation outside its package: ${id}`);
      }
      return relative.split(path.sep).join('/');
    }).sort();
}
const chunks = (Array.isArray(clientBuild) ? clientBuild : [clientBuild]).flatMap(result => result.output);
await writeFile(path.join(root, 'dist/build-inputs.json'), `${JSON.stringify({
  scope: 'Resolved source inputs only; runtime ownership and settlement are checked separately.',
  client: packageInputs(chunks.filter(item => item.type === 'chunk').flatMap(item => Object.keys(item.modules))),
  server: packageInputs(Object.keys(serverBuild.metafile.inputs).map(id => path.resolve(id))),
}, null, 2)}\n`);
