import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { galleryPhotoLimit } from '../public/shared.mjs';
import { newListingVisibility, productPayload } from '../listing.mjs';

const [mode, originInput, output, adminPath = '/workbench'] = process.argv.slice(2);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const format = 'just-scooter-shop/catalog-v1';

function archiveEntry(item, photos) {
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    price: item.price ? String(item.price) : '',
    status: item.status,
    condition: item.condition,
    contents: item.contents,
    spec: item.spec,
    description: item.description,
    telegram: item.telegram,
    compatibility: Object.fromEntries(Object.entries(item.compatibility).map(([key, value]) => [
      key, Array.isArray(value) ? value : String(value),
    ])),
    visibility: item.published ? 'published' : item.draft ? 'draft' : 'hidden',
    photos,
  };
}

function stageLegacyPhoto(entry) {
  const first = entry.photos[0];
  if (!first || Buffer.from(first.data.split(',', 2)[1], 'base64').length <= galleryPhotoLimit) return null;
  const { photos, ...fields } = entry;
  const visibility = entry.visibility === 'draft' ? 'draft' : 'hidden';
  return { ...fields, visibility, photo: photos[0].data };
}

async function main() {
  if (!['export', 'restore'].includes(mode) || !originInput || !output || !/^\/[a-z][a-z0-9-]{2,63}$/.test(adminPath)) {
    throw new Error('Использование: node scripts/catalog-transfer.mjs export|restore https://сайт каталог.json [/workbench]');
  }
  const origin = new URL(originInput);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname);
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && local)) {
    throw new Error('Для переноса используйте HTTPS или локальный сервер.');
  }
  if (origin.username || origin.password) throw new Error('В ссылке не должно быть логина или пароля.');
  const passwordFile = process.env.JSS_TRANSFER_PASSWORD_FILE;
  if (!passwordFile) throw new Error('Задайте JSS_TRANSFER_PASSWORD_FILE с путём к файлу пароля администратора целевого сайта.');
  const password = (await readFile(passwordFile, 'utf8')).trimEnd();
  let cookie;

  async function api(path, body) {
    const headers = cookie ? { Cookie: cookie } : {};
    if (body !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', Origin: origin.origin });
    const res = await fetch(new URL(path, origin.origin), {
      headers, redirect: 'error', signal: AbortSignal.timeout(60000),
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => ({}));
      throw new Error(problem.error || 'Ошибка HTTP ' + res.status);
    }
    return res;
  }
  const login = await api(adminPath + '/login', { password });
  cookie = login.headers.get('Set-Cookie')?.split(';')[0];
  if (!cookie?.startsWith('jss_session=')) throw new Error('Не удалось получить сессию администратора.');

  async function list() {
    const items = [];
    let page = 0;
    for (;;) {
      const data = await (await api(adminPath + '/list?page=' + page++)).json();
      items.push(...data.items);
      if (!data.hasNext) return items;
    }
  }

  async function download(id) {
    const item = await (await api(adminPath + '/listing?id=' + encodeURIComponent(id))).json();
    const photos = [];
    for (const [index, path] of item.images.entries()) {
      if (!path.startsWith(adminPath + '/photo/' + id)) throw new Error('Некорректная ссылка на фото.');
      const photo = await api(path);
      const type = photo.headers.get('Content-Type');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new Error('Неизвестный формат фото.');
      const data = 'data:' + type + ';base64,' + Buffer.from(await photo.arrayBuffer()).toString('base64');
      photos.push({ data, caption: item.captions[index] || '' });
    }
    return archiveEntry(item, photos);
  }

  try {
    if (mode === 'export') {
      const before = await list();
      const items = [];
      for (const item of before) items.push(await download(item.id));
      if (!isDeepStrictEqual(before, await list())) throw new Error('Каталог изменился во время выгрузки. Повторите экспорт.');
      await writeFile(output, JSON.stringify({ format, exportedAt: new Date().toISOString(), items }, null, 2) + '\n',
        { mode: 0o600, flag: 'wx' });
      console.log('Объявлений в архиве: ' + items.length + '. Фото: ' + items.reduce((count, item) => count + item.photos.length, 0) + '.');
      return;
    }

    const backup = JSON.parse(await readFile(output, 'utf8'));
    if (backup.format !== format || !Array.isArray(backup.items)) throw new Error('Неизвестный формат архива.');
    const entries = new Map();
    for (const item of backup.items) {
      if (!item || !uuid.test(item.id) || entries.has(item.id) || !Array.isArray(item.photos)) throw new Error('Некорректное объявление в архиве.');
      const { draft } = newListingVisibility(item.visibility);
      const staged = stageLegacyPhoto(item);
      if (staged) {
        productPayload(staged, 0, draft);
        productPayload({ ...item, photos: [{ index: 0, caption: item.photos[0].caption }, ...item.photos.slice(1)] }, 1, draft);
      } else {
        productPayload(item, 0, draft);
      }
      entries.set(item.id, { item, staged });
    }
    const existing = new Map();
    for (const summary of await list()) {
      const planned = entries.get(summary.id);
      if (!planned) throw new Error('В целевом каталоге есть другие объявления. Для восстановления нужен новый каталог.');
      const current = await download(summary.id);
      if (!isDeepStrictEqual(current, planned.item)) {
        const { item, staged } = planned;
        if (!staged || current.visibility !== staged.visibility) throw new Error('В целевом каталоге есть объявление с другими данными.');
        const stagedEntry = { ...item, visibility: staged.visibility, photos: [{ data: staged.photo, caption: '' }] };
        const beforePublish = { ...item, visibility: staged.visibility };
        if (!isDeepStrictEqual(current, stagedEntry) && !isDeepStrictEqual(current, beforePublish)) {
          throw new Error('В целевом каталоге есть объявление с другими данными.');
        }
      }
      existing.set(summary.id, { summary, current });
    }

    let count = 0;
    for (const { item, staged } of [...entries.values()].reverse()) {
      const prior = existing.get(item.id);
      if (prior && isDeepStrictEqual(prior.current, item)) continue;
      if (!staged) {
        await api(adminPath + '/publish', item);
      } else {
        if (!prior) await api(adminPath + '/publish', staged);
        if (!prior || !isDeepStrictEqual(prior.current.photos, item.photos)) {
          await api(adminPath + '/edit', {
            ...item, revision: prior?.summary.revision ?? 0,
            photos: [{ index: 0, caption: item.photos[0].caption }, ...item.photos.slice(1)],
          });
        }
        if (item.visibility === 'published') await api(adminPath + '/restore', { id: item.id });
      }
      count++;
    }
    console.log('Восстановлено объявлений: ' + count + '.');
  } finally {
    await api(adminPath + '/logout', {}).catch(() => {});
  }
}

main().catch((issue) => {
  console.error(issue.message);
  process.exitCode = 1;
});
