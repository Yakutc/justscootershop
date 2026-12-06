const admin = '/workbench';
const sessionName = 'jss_session';
const sessionSeconds = 8 * 60 * 60;
const staticTypes = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', mjs: 'text/javascript; charset=utf-8', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
const authKey = 'auth.json';
const catalogKey = 'catalog.json';
const initialAuth = () => ({ sessions: {}, failures: [] });
const initialCatalog = () => ({ listings: [], everPublished: false });
const hex = (bytes) => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
const sha = async (value) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function response(content, status, headers) {
  return new Response(content, { status, headers: { ...securityHeaders, ...headers } });
}
function json(content, status = 200, headers = {}) {
  return response(JSON.stringify(content), status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
}
async function readJson(request, limit) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') error(415, 'Ожидаются данные в формате JSON.');
  if (Number(request.headers.get('content-length')) > limit) error(413, 'Файл слишком большой.');
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Не удалось прочитать данные.');
  const utf8 = new TextDecoder();
  let length = 0;
  let source = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      error(413, 'Файл слишком большой.');
    }
    source += utf8.decode(value, { stream: true });
  }
  try {
    const data = JSON.parse(source + utf8.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid requests share one response. */ }
  error(400, 'Не удалось прочитать данные.');
}

async function readRecord(store, key, initial) {
  const object = await store.get(key);
  return { value: object ? await object.json() : initial(), etag: object?.etag };
}

// Optimistic conditional writes keep concurrent publication and sessions consistent.
async function updateRecord(store, key, initial, change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { value, etag } = await readRecord(store, key, initial);
    const result = change(value);
    if (result === null) return;
    const succeeded = await store.put(key, JSON.stringify(value), {
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/json' }
    });
    if (succeeded) return;
  }
  error(503, 'Данные меняются. Попробуйте ещё раз.');
}

function tokenFrom(request) {
  return request.headers.get('cookie')?.match(/(?:^|;\s*)jss_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}
function cookie(token, age) {
  return `${sessionName}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
}
async function session(request, store) {
  const token = tokenFrom(request);
  if (!token) return null;
  const [key, { value }] = await Promise.all([sha(token), readRecord(store, authKey, initialAuth)]);
  return value.sessions[key] > Date.now() ? key : null;
}
function equalHash(expected, actual) {
  let mismatch = 0;
  for (let i = 0; i < 64; i++) mismatch |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return mismatch === 0;
}
async function login(request, env) {
  const store = env.BUCKET;
  const data = await readJson(request, 2048);
  const now = Date.now();
  const valid = typeof data.password === 'string' && equalHash(env.JSS_ADMIN_HASH, await sha(data.password));
  const raw = valid ? randomToken() : '';
  const sessionId = valid ? await sha(raw) : '';
  const priorSession = valid && tokenFrom(request) ? await sha(tokenFrom(request)) : '';
  await updateRecord(store, authKey, initialAuth, (auth) => {
    auth.failures = auth.failures.filter((time) => time > now - 5 * 60_000);
    if (auth.failures.length >= 15) error(429, 'Слишком много попыток. Попробуйте через несколько минут.');
    if (!valid) {
      auth.failures.push(now);
      return;
    }
    delete auth.sessions[priorSession];
    auth.sessions = Object.fromEntries(Object.entries(auth.sessions).filter(([, expires]) => expires > now));
    auth.sessions[sessionId] = now + sessionSeconds * 1000;
  });
  if (!valid) error(401, 'Неверный пароль.', 'password');
  return json({ signedIn: true }, 200, { 'Set-Cookie': cookie(raw, sessionSeconds) });
}

function storedPhotoKeys(listing) {
  return listing.photoKeys ?? [listing.photoKey].filter(Boolean);
}

function storeListingView(item) {
  return publicListing(item, storedPhotoKeys(item).length);
}

async function catalog(store, demos) {
  const { value } = await readRecord(store, catalogKey, initialCatalog);
  if (demos && !value.everPublished) return { items: demoItems, demo: true };
  return { items: value.listings.filter((item) => item.published).map(storeListingView), demo: false };
}

const uploadPath = /^([0-9a-f-]{36})(?:\/([2-5]))?$/;

async function listingPhoto(request, store, path, privatePhoto = false) {
  const [, id, position] = path.match(uploadPath) || [];
  if (!id) error(404, 'Фото не найдено.');
  const { value } = await readRecord(store, catalogKey, initialCatalog);
  const listing = value.listings.find((item) => item.id === id && (privatePhoto || item.published));
  const key = listing && storedPhotoKeys(listing)[Number(position || 1) - 1];
  if (!key) error(404, 'Фото не найдено.');
  const photo = request.method === 'HEAD' ? await store.head(key) : await store.get(key);
  if (!photo) error(404, 'Фото не найдено.');
  return response(request.method === 'HEAD' ? null : photo.body, 200, {
    'Content-Type': photo.httpMetadata.contentType,
    'Cache-Control': privatePhoto ? 'no-store' : 'public, max-age=300'
  });
}

async function adminApi(request, url, env) {
  const store = env.BUCKET;
  const action = url.pathname.slice(admin.length + 1);
  if (!/^[0-9a-f]{64}$/.test(env.JSS_ADMIN_HASH || '')) error(503, 'Вход администратора ещё не настроен.');
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) error(403, 'Запрос должен быть отправлен со страницы магазина.');
  if (request.method === 'POST' && action === 'login') return login(request, env);
  const active = await session(request, store);
  if (request.method === 'GET' && action === 'session') return json({ signedIn: Boolean(active) });
  if (!active) error(401, 'Войдите, чтобы продолжить.');
  if (request.method === 'GET' && action === 'listing') {
    const { value } = await readRecord(store, catalogKey, initialCatalog);
    const item = value.listings.find((entry) => entry.id === url.searchParams.get('id'));
    if (!item) error(404, 'Объявление не найдено.');
    const revision = item.revision ?? 0;
    const count = storedPhotoKeys(item).length;
    return json({
      ...publicListing(item, count), revision, published: item.published, draft: Boolean(item.draft),
      images: photoUrls(item.id, count, revision, admin + '/photo/')
    });
  }
  if (['GET', 'HEAD'].includes(request.method) && action.startsWith('photo/')) {
    return listingPhoto(request, store, action.slice(6), true);
  }
  if (request.method === 'GET' && action === 'list') {
    const page = Math.max(0, Math.min(1_000_000, Number.parseInt(url.searchParams.get('page'), 10) || 0));
    const { value } = await readRecord(store, catalogKey, initialCatalog);
    const items = value.listings.slice(page * 12, (page + 1) * 12).map(({ id, title, price, published, draft, status = 'available', revision = 0 }) => ({ id, title, price, published, draft: Boolean(draft), status, revision }));
    return json({ items, hasNext: value.listings.length > (page + 1) * 12 });
  }
  if (request.method === 'POST' && action === 'logout') {
    await updateRecord(store, authKey, initialAuth, (auth) => { delete auth.sessions[active]; });
    return json({ signedIn: false }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  if (request.method === 'POST' && (action === 'publish' || action === 'edit')) {
    const input = await readJson(request, listingBodyLimit);
    if (typeof input.id !== 'string' || !uuid.test(input.id)) error(400, 'Обновите страницу и попробуйте ещё раз.');
    const { value } = await readRecord(store, catalogKey, initialCatalog);
    const prior = value.listings.find((item) => item.id === input.id);
    const editing = action === 'edit';
    if (editing) verifyRevision(input, prior);
    else if (prior) return json({ id: input.id }, 201);
    const visibility = editing ? null : newListingVisibility(input.visibility);
    const priorPhotos = editing ? storedPhotoKeys(prior) : [];
    const { listing, photos } = productPayload(input, priorPhotos.length, editing ? Boolean(prior.draft) : visibility.draft);
    const photoKeys = [];
    for (const { bytes, type, index } of photos) {
      if (index !== undefined) {
        photoKeys.push(priorPhotos[index]);
        continue;
      }
      const digest = hex(await crypto.subtle.digest('SHA-256', bytes));
      const key = 'photos/' + input.id + '/' + digest;
      await store.put(key, bytes, {
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: type }
      });
      photoKeys.push(key);
    }
    const updated = { ...listing, photoKey: photoKeys[0], photoKeys, captions: photos.map((photo) => photo.caption || '') };
    await updateRecord(store, catalogKey, initialCatalog, (record) => {
      const current = record.listings.find((item) => item.id === input.id);
      if (editing) {
        verifyRevision(input, current);
        Object.assign(current, updated, { revision: input.revision + 1 });
        return;
      }
      if (current) return null;
      record.listings.unshift({ ...updated, id: input.id, ...visibility });
      if (visibility.published) record.everPublished = true;
    });
    return json({ id: input.id }, editing ? 200 : 201);
  }
  if (request.method === 'POST' && (action === 'hide' || action === 'restore')) {
    const { id } = await readJson(request, 1024);
    await updateRecord(store, catalogKey, initialCatalog, (record) => {
      const item = record.listings.find((entry) => entry.id === id);
      if (!item) error(404, 'Объявление не найдено.');
      if (action === 'restore') verifyListingPrice(item.price);
      item.published = Number(action === 'restore');
      if (item.published) {
        item.draft = false;
        record.everPublished = true;
      }
    });
    return json({ ok: true });
  }
  error(404, 'Страница не найдена.');
}

function staticAsset(request, path) {
  const filename = path === '/' ? '/index.html' : path === admin ? '/admin.html' : path === admin + '/client.mjs' ? '/admin.mjs' : path;
  const privateRoute = path === admin || path === admin + '/client.mjs';
  if (!privateRoute && ['/admin.html', '/admin.mjs', '/part.html'].includes(path)) error(404, 'Страница не найдена.');
  if (!Object.hasOwn(assets, filename)) error(404, 'Страница не найдена.');
  const extension = filename.split('.').at(-1);
  let body = decode(assets[filename]);
  if (path === admin) body = new TextDecoder().decode(body).replace('ADMIN_CLIENT', admin + '/client.mjs');
  return response(request.method === 'HEAD' ? null : body, 200, {
    'Content-Type': staticTypes[extension],
    'Cache-Control': extension === 'html' ? 'no-store' : 'public, max-age=300',
    ...(privateRoute ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}),
    ...(path === admin ? { 'Content-Security-Policy': securityHeaders['Content-Security-Policy'].replace('data:;', 'data: blob:;') } : {})
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === '/api/products' && request.method === 'GET') return json(await catalog(env.BUCKET, env.JSS_DEMO === '1'));
      if (path.startsWith(admin + '/') && path !== admin + '/client.mjs') return await adminApi(request, url, env);
      if (!['GET', 'HEAD'].includes(request.method)) error(405, 'Метод не поддерживается.');
      if (path.startsWith('/uploads/')) return await listingPhoto(request, env.BUCKET, path.slice(9));
      if (path.startsWith('/part/')) {
        const id = path.match(partPath)?.[1];
        const { items } = await catalog(env.BUCKET, env.JSS_DEMO === '1');
        const item = items.find((entry) => entry.id === id);
        const template = new TextDecoder().decode(decode(assets['/part.html']));
        return response(request.method === 'HEAD' ? null : renderPart(template, item, url.origin), item ? 200 : 404, {
          'Content-Type': staticTypes.html, 'Cache-Control': 'no-store'
        });
      }
      return staticAsset(request, path);
    } catch (issue) {
      if (!issue.status) console.error(issue);
      return json({ error: issue.status ? issue.message : 'Ошибка сервера. Попробуйте ещё раз.', field: issue.field }, issue.status || 500);
    }
  }
};
