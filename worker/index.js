const admin = '/workbench';
const sessionName = 'jss_session';
const sessionSeconds = 8 * 60 * 60;
const uploadLimit = 3 * 1024 * 1024;
const photoTypes = { 'image/jpeg': [255, 216, 255], 'image/png': [137, 80, 78, 71, 13, 10, 26, 10], 'image/webp': [82, 73, 70, 70] };
const staticTypes = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', mjs: 'text/javascript; charset=utf-8', webp: 'image/webp', svg: 'image/svg+xml' };
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
const authKey = 'auth.json';
const catalogKey = 'catalog.json';
const initialAuth = () => ({ sessions: {}, failures: [] });
const initialCatalog = () => ({ listings: [], everPublished: false });
const hex = (bytes) => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
const sha = async (value) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const decode = (value) => Uint8Array.from(atob(value), x => x.charCodeAt(0));
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function response(content, status, headers) {
  return new Response(content, { status, headers: { ...securityHeaders, ...headers } });
}
function json(content, status = 200, headers = {}) {
  return response(JSON.stringify(content), status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
}
function error(status, message, field) {
  throw Object.assign(new Error(message), { status, field });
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

function productPayload(data) {
  function field(key, label, max, required = false) {
    const value = typeof data[key] === 'string' ? data[key].trim() : '';
    if (required && !value) error(400, label, key);
    if (value.length > max) error(400, 'Максимум ' + max + ' символов.', key);
    return value;
  }
  const title = field('title', 'Введите название детали.', 100, true);
  const category = field('category', 'Выберите категорию.', 20, true);
  if (!Object.hasOwn(categories, category)) error(400, 'Выберите категорию из списка.', 'category');
  const spec = field('spec', '', 100);
  const description = field('description', 'Добавьте состояние или описание детали.', 1500, true);
  const rawPrice = field('price', 'Введите цену в рублях.', 7, true);
  if (!/^\d{1,7}$/.test(rawPrice) || Number(rawPrice) < 1) error(400, 'Укажите целую цену от 1 до 9 999 999 ₽.', 'price');
  let telegram = field('telegram', '', 200);
  if (telegram) {
    if (!/^https:\/\/t\.me\/[a-z0-9_]{5,32}(?:\/[1-9]\d{0,14})?\/?$/i.test(telegram)) error(400, 'Вставьте ссылку https://t.me/имя или https://t.me/канал/123.', 'telegram');
    telegram = telegram.replace(/\/$/, '');
  }
  let photo;
  let photoType;
  if (data.photo) {
    if (typeof data.photo !== 'string' || data.photo.length > Math.ceil(uploadLimit / 3) * 4 + 30) error(413, 'Загрузите фото до 3 МБ.', 'photo');
    const match = data.photo.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) error(400, 'Поддерживаются JPG, PNG и WebP.', 'photo');
    photoType = match[1];
    try { photo = decode(match[2]); } catch { error(400, 'Выберите корректное фото.', 'photo'); }
    const valid = photoTypes[photoType].every((byte, i) => byte === photo[i]) &&
      (photoType !== 'image/webp' || [87, 69, 66, 80].every((byte, i) => byte === photo[8 + i]));
    if (!valid || photo.byteLength > uploadLimit) error(400, 'Выберите корректное фото до 3 МБ.', 'photo');
  }
  return { listing: { title, category, spec, description, price: Number(rawPrice), telegram }, photo, photoType };
}

async function catalog(store, demos) {
  const { value } = await readRecord(store, catalogKey, initialCatalog);
  if (demos && !value.everPublished) return json({ items: demoItems, demo: true });
  const items = value.listings.filter((item) => item.published).map(({ photoKey, published, ...item }) => ({
    ...item, image: photoKey ? '/uploads/' + item.id : ''
  }));
  return json({ items, demo: false });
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
  if (request.method === 'GET' && action === 'list') {
    const page = Math.max(0, Math.min(1_000_000, Number.parseInt(url.searchParams.get('page'), 10) || 0));
    const { value } = await readRecord(store, catalogKey, initialCatalog);
    const items = value.listings.slice(page * 12, (page + 1) * 12).map(({ id, title, price, published }) => ({ id, title, price, published }));
    return json({ items, hasNext: value.listings.length > (page + 1) * 12 });
  }
  if (request.method === 'POST' && action === 'logout') {
    await updateRecord(store, authKey, initialAuth, (auth) => { delete auth.sessions[active]; });
    return json({ signedIn: false }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  if (request.method === 'POST' && action === 'publish') {
    const input = await readJson(request, Math.ceil(uploadLimit / 3) * 4 + 8192);
    if (typeof input.id !== 'string' || !uuid.test(input.id)) error(400, 'Обновите страницу и попробуйте ещё раз.');
    const { value } = await readRecord(store, catalogKey, initialCatalog);
    if (value.listings.some((item) => item.id === input.id)) return json({ id: input.id }, 201);
    const { listing, photo, photoType } = productPayload(input);
    let photoKey;
    if (photo) {
      const digest = hex(await crypto.subtle.digest('SHA-256', photo));
      photoKey = 'photos/' + input.id + '/' + digest;
      await store.put(photoKey, photo, { httpMetadata: { contentType: photoType } });
    }
    await updateRecord(store, catalogKey, initialCatalog, (record) => {
      if (record.listings.some((item) => item.id === input.id)) return null;
      record.listings.unshift({ ...listing, id: input.id, published: 1, photoKey });
      record.everPublished = true;
    });
    return json({ id: input.id }, 201);
  }
  if (request.method === 'POST' && (action === 'hide' || action === 'restore')) {
    const { id } = await readJson(request, 1024);
    await updateRecord(store, catalogKey, initialCatalog, (record) => {
      const item = record.listings.find((entry) => entry.id === id);
      if (!item) error(404, 'Объявление не найдено.');
      item.published = Number(action === 'restore');
    });
    return json({ ok: true });
  }
  error(404, 'Страница не найдена.');
}

function staticAsset(request, path) {
  const filename = path === '/' ? '/index.html' : path === admin ? '/admin.html' : path === admin + '/client.mjs' ? '/admin.mjs' : path;
  const privateRoute = path === admin || path === admin + '/client.mjs';
  if (!privateRoute && ['/admin.html', '/admin.mjs'].includes(path)) error(404, 'Страница не найдена.');
  if (!Object.hasOwn(assets, filename)) error(404, 'Страница не найдена.');
  const extension = filename.split('.').at(-1);
  let body = decode(assets[filename]);
  if (path === admin) body = new TextDecoder().decode(body).replace('ADMIN_CLIENT', admin + '/client.mjs');
  return response(request.method === 'HEAD' ? null : body, 200, {
    'Content-Type': staticTypes[extension],
    'Cache-Control': extension === 'html' ? 'no-store' : 'public, max-age=300',
    ...(privateRoute ? { 'X-Robots-Tag': 'noindex, nofollow' } : {})
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === '/api/products' && request.method === 'GET') return await catalog(env.BUCKET, env.JSS_DEMO === '1');
      if (path.startsWith(admin + '/') && path !== admin + '/client.mjs') return await adminApi(request, url, env);
      if (!['GET', 'HEAD'].includes(request.method)) error(405, 'Метод не поддерживается.');
      if (path.startsWith('/uploads/')) {
        const { value } = await readRecord(env.BUCKET, catalogKey, initialCatalog);
        const listing = value.listings.find((item) => item.id === path.slice(9) && item.published);
        if (!listing?.photoKey) error(404, 'Фото не найдено.');
        const photo = request.method === 'HEAD' ? await env.BUCKET.head(listing.photoKey) : await env.BUCKET.get(listing.photoKey);
        if (!photo) error(404, 'Фото не найдено.');
        return response(request.method === 'HEAD' ? null : photo.body, 200, { 'Content-Type': photo.httpMetadata.contentType, 'Cache-Control': 'public, max-age=300' });
      }
      return staticAsset(request, path);
    } catch (issue) {
      if (!issue.status) console.error(issue);
      return json({ error: issue.status ? issue.message : 'Ошибка сервера. Попробуйте ещё раз.', field: issue.field }, issue.status || 500);
    }
  }
};
