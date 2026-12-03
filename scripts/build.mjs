import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const publicDirectory = fileURLToPath(new URL('public/', root));
const files = await readdir(publicDirectory, { recursive: true, withFileTypes: true });
const assets = {};
for (const file of files.filter((entry) => entry.isFile())) {
  const filename = join(file.parentPath, file.name);
  const key = '/' + relative(publicDirectory, filename).split(sep).join('/');
  assets[key] = (await readFile(filename)).toString('base64');
}
const shared = await import('../public/shared.mjs');
const serverConstants = ['categories', 'maxPhotos', 'galleryPhotoLimit', 'statuses', 'conditions', 'compatibilityByCategory', 'compatibilityFields', 'telegramContact'];
const { demoItems } = await import('../demo.mjs');
const app = (await readFile(new URL('worker/index.js', root), 'utf8')).replace('export default {', 'const app = {');
const listing = (await readFile(new URL('listing.mjs', root), 'utf8'))
  .replace(/^import .*;\n/gm, '')
  .replace(/^export /gm, '');
const part = (await readFile(new URL('part-page.mjs', root), 'utf8'))
  .replace(/^import .*;\n/gm, '')
  .replace(/^export /gm, '');
const storage = await readFile(new URL('worker/storage.js', root), 'utf8');
await mkdir(dist, { recursive: true });
await writeFile(new URL('_worker.js', dist), [
  'const assets = ' + JSON.stringify(assets) + ';',
  ...serverConstants.map((name) => 'const ' + name + ' = ' + JSON.stringify(shared[name]) + ';'),
  ...['rubles', 'compatibilityLabel'].map((name) => 'const ' + name + ' = ' + shared[name] + ';'),
  'const money = new Intl.NumberFormat("ru-RU");',
  'const demoItems = ' + JSON.stringify(demoItems) + ';',
  listing,
  part,
  app,
  storage,
  'export default { fetch(request, env) { return app.fetch(request, { JSS_ADMIN_HASH: env.JSS_ADMIN_HASH, JSS_DEMO: env.JSS_DEMO, BUCKET: new D1ObjectStore(env.DB) }); } };'
].join('\n'));
await writeFile(new URL('_routes.json', dist), JSON.stringify({ version: 1, include: ['/*'], exclude: [] }));
