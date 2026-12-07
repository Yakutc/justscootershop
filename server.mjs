import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { error, listingBodyLimit, newListingVisibility, photoUrls, productPayload, publicListing, verifyListingPrice, verifyRevision } from './listing.mjs';
import { partPath, renderPart } from './part-page.mjs';
import { demoItems } from './demo.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const storage = resolve(process.env.JSS_DATA_DIR || resolve(root, 'data'));
const demo = process.env.JSS_DEMO === '1';
const configuredOrigin = process.env.JSS_ORIGIN ? new URL(process.env.JSS_ORIGIN).origin : '';
const secure = configuredOrigin.startsWith('https:');
const password = process.env.JSS_ADMIN_PASSWORD || '';
const adminPath = process.env.JSS_ADMIN_PATH || '/workbench';
if (!/^\/[a-z][a-z0-9-]{2,63}$/.test(adminPath) || ['/style', '/media', '/api', '/uploads'].includes(adminPath)) {
  throw new Error('JSS_ADMIN_PATH must be a single path such as /workbench');
}
if (password && password.length < 16) throw new Error('JSS_ADMIN_PASSWORD must contain at least 16 characters');

const sessionSeconds = 8 * 60 * 60;
const sha = (value) => createHash('sha256').update(value).digest();
const expectedPassword = sha(password);
mkdirSync(storage, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(storage, 'catalog.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS listing (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
    spec TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL,
    telegram TEXT NOT NULL, image_type TEXT, image BLOB,
    published INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS listing_photo (
    listing_id TEXT NOT NULL REFERENCES listing(id), position INTEGER NOT NULL,
    image_type TEXT NOT NULL, image BLOB NOT NULL,
    PRIMARY KEY (listing_id, position)
  );
  CREATE TABLE IF NOT EXISTS listing_details (
    listing_id TEXT PRIMARY KEY REFERENCES listing(id), metadata TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS session (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS login_attempt (tried INTEGER NOT NULL);
`);
const images = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const fileTypes = { ...images, '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };
const assets = new Set(['/style.css', '/storefront.css', '/fonts/inter-cyrillic.woff2', '/fonts/inter-latin.woff2', '/shop.mjs', '/shared.mjs', '/photo.mjs', '/part.mjs', '/media/mark.svg', '/media/wheel.webp', '/media/deck.webp', '/media/fork.webp', '/media/clamp.webp',
  '/media/specimen-atlas.webp', '/media/specimen-panda.webp', '/media/specimen-racy.webp', '/media/specimen-sylphe.webp']);

function reply(res, status, value, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(value));
}

async function readJson(req, limit) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') error(415, 'Ожидаются данные в формате JSON.');
  if (Number(req.headers['content-length']) > limit) error(413, 'Файл слишком большой.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) { req.resume(); error(413, 'Файл слишком большой.'); }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid JSON uses the same response as a non-object body. */ }
  error(400, 'Не удалось прочитать данные.');
}

function verifyOrigin(req) {
  const localOrigin = 'http://' + req.headers.host;
  if (req.headers.origin !== (configuredOrigin || localOrigin)) error(403, 'Запрос должен быть отправлен со страницы магазина.');
}

function getSession(req) {
  const raw = req.headers.cookie?.match(/(?:^|;\s*)jss_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!raw) return null;
  const token = sha(raw).toString('hex');
  return db.prepare('SELECT token FROM session WHERE token = ? AND expires > ?').get(token, Date.now())?.token ?? null;
}

function cookie(value, age) {
  return `jss_session=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

const listingFields = `SELECT listing.id, title, category, spec, description, price, telegram, published, metadata,
  image IS NOT NULL AS has_image,
  (SELECT count(*) FROM listing_photo WHERE listing_id = listing.id) AS extra_photos
  FROM listing LEFT JOIN listing_details ON listing_details.listing_id = listing.id`;

function listingRecord(row) {
  const { metadata, has_image, extra_photos, ...fields } = row;
  return { ...fields, ...JSON.parse(metadata ?? '{}'), photoCount: has_image + extra_photos };
}

function listProducts() {
  const rows = db.prepare(listingFields + ' WHERE published = 1 ORDER BY created DESC, listing.rowid DESC').all();
  const items = rows.map((row) => {
    const item = listingRecord(row);
    return publicListing(item, item.photoCount);
  });
  return { items: items.length || !demo ? items : demoItems, demo: demo && !items.length };
}

const photoPath = /^([0-9a-f-]{36})(?:\/([2-5]))?$/;

function readListingPhoto(id, position, privatePhoto = false) {
  const visibility = privatePhoto ? '' : ' AND listing.published = 1';
  return position === 1
    ? db.prepare('SELECT image, image_type FROM listing WHERE id = ?' + visibility).get(id)
    : db.prepare(`SELECT photo.image, photo.image_type FROM listing_photo AS photo
      JOIN listing ON listing.id = photo.listing_id WHERE listing.id = ? AND photo.position = ?` + visibility).get(id, position);
}

function sendPhoto(req, res, path, privatePhoto = false) {
  const [, id, position] = path.match(photoPath) || [];
  const row = id && readListingPhoto(id, Number(position || 1), privatePhoto);
  if (!row?.image) error(404, 'Фото не найдено.');
  res.writeHead(200, {
    'Content-Type': row.image_type, 'Content-Length': row.image.length,
    'Cache-Control': privatePhoto ? 'no-store' : 'public, max-age=300'
  });
  return res.end(req.method === 'HEAD' ? undefined : row.image);
}

function saveListing(body, editing) {
  if (typeof body.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.id)) error(400, 'Обновите страницу и попробуйте ещё раз.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = db.prepare(listingFields + ' WHERE listing.id = ?').get(body.id);
    const prior = previous && listingRecord(previous);
    if (editing) verifyRevision(body, prior);
    else if (prior) {
      db.exec('COMMIT');
      return;
    }
    const visibility = editing ? prior : newListingVisibility(body.visibility);
    const { listing, photos } = productPayload(body, editing ? prior.photoCount : 0, Boolean(visibility.draft));
    const gallery = photos.map(({ index, bytes, type }) => {
      if (index === undefined) return { bytes, type };
      const stored = readListingPhoto(body.id, index + 1, true);
      return { bytes: stored.image, type: stored.image_type };
    });
    const [cover, ...rest] = gallery;
    const values = [listing.title, listing.category, listing.spec, listing.description, listing.price, listing.telegram,
      cover?.type ?? null, cover?.bytes ?? null];
    if (editing) {
      db.prepare(`UPDATE listing SET title = ?, category = ?, spec = ?, description = ?, price = ?, telegram = ?,
        image_type = ?, image = ? WHERE id = ?`).run(...values, body.id);
      db.prepare('DELETE FROM listing_photo WHERE listing_id = ?').run(body.id);
    } else {
      db.prepare(`INSERT INTO listing (title, category, spec, description, price, telegram, image_type, image, id, created, published)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...values, body.id, Date.now(), visibility.published);
    }
    const insert = db.prepare('INSERT INTO listing_photo (listing_id, position, image_type, image) VALUES (?, ?, ?, ?)');
    for (const [index, { bytes, type }] of rest.entries()) insert.run(body.id, index + 2, type, bytes);
    const { status, condition, contents, compatibility } = listing;
    const metadata = { status, condition, contents, compatibility, captions: photos.map((photo) => photo.caption || ''),
      revision: editing ? body.revision + 1 : 0, draft: Boolean(visibility.draft) };
    db.prepare(`INSERT INTO listing_details VALUES (?, ?)
      ON CONFLICT(listing_id) DO UPDATE SET metadata = excluded.metadata`).run(body.id, JSON.stringify(metadata));
    db.exec('COMMIT');
  } catch (issue) {
    db.exec('ROLLBACK');
    throw issue;
  }
}

async function api(req, res, path) {
  if (req.method === 'GET' && path === '/api/products') return reply(res, 200, listProducts());
  if (!path.startsWith(adminPath + '/')) error(404, 'Страница не найдена.');
  if (!password) error(503, 'Вход администратора ещё не настроен.');
  const action = path.slice(adminPath.length + 1);
  if (req.method === 'GET' && action === 'session') return reply(res, 200, { signedIn: Boolean(getSession(req)) });
  if (req.method === 'POST') verifyOrigin(req);
  if (req.method === 'POST' && action === 'login') {
    const data = await readJson(req, 2048);
    const now = Date.now();
    const attempts = db.prepare('SELECT count(*) AS total FROM login_attempt WHERE tried > ?').get(now - 5 * 60 * 1000).total;
    if (attempts >= 15) error(429, 'Слишком много попыток. Попробуйте через несколько минут.');
    if (typeof data.password !== 'string' || !timingSafeEqual(sha(data.password), expectedPassword)) {
      db.prepare('DELETE FROM login_attempt WHERE tried <= ?').run(now - 5 * 60 * 1000);
      db.prepare('INSERT INTO login_attempt VALUES (?)').run(now);
      error(401, 'Неверный пароль.', 'password');
    }
    const raw = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM session WHERE expires <= ? OR token = ?').run(now, getSession(req) ?? '');
    db.prepare('INSERT INTO session VALUES (?, ?)').run(sha(raw).toString('hex'), now + sessionSeconds * 1000);
    return reply(res, 200, { signedIn: true }, { 'Set-Cookie': cookie(raw, sessionSeconds) });
  }
  const session = getSession(req);
  if (!session) error(401, 'Войдите, чтобы продолжить.');
  if (req.method === 'POST' && action === 'logout') {
    db.prepare('DELETE FROM session WHERE token = ?').run(session);
    return reply(res, 200, { signedIn: false }, { 'Set-Cookie': cookie('', 0) });
  }
  const query = new URL(req.url, 'http://local').searchParams;
  if (req.method === 'GET' && action === 'listing') {
    const row = db.prepare(listingFields + ' WHERE listing.id = ?').get(query.get('id'));
    if (!row) error(404, 'Объявление не найдено.');
    const item = listingRecord(row);
    const revision = item.revision ?? 0;
    return reply(res, 200, {
      ...publicListing(item, item.photoCount), revision, published: item.published, draft: Boolean(item.draft),
      images: photoUrls(item.id, item.photoCount, revision, adminPath + '/photo/')
    });
  }
  if (['GET', 'HEAD'].includes(req.method) && action.startsWith('photo/')) return sendPhoto(req, res, action.slice(6), true);
  if (req.method === 'GET' && action === 'list') {
    const page = Math.max(0, Math.min(1_000_000, Number.parseInt(query.get('page'), 10) || 0));
    const items = db.prepare(`SELECT listing.id, title, price, published, coalesce(json_extract(metadata, '$.draft'), 0) AS draft,
      coalesce(json_extract(metadata, '$.status'), 'available') AS status,
      coalesce(json_extract(metadata, '$.revision'), 0) AS revision
      FROM listing LEFT JOIN listing_details ON listing_details.listing_id = listing.id
      ORDER BY created DESC, listing.rowid DESC LIMIT 13 OFFSET ?`).all(page * 12);
    return reply(res, 200, { items: items.slice(0, 12), hasNext: items.length > 12 });
  }
  if (req.method === 'POST' && (action === 'publish' || action === 'edit')) {
    const body = await readJson(req, listingBodyLimit);
    saveListing(body, action === 'edit');
    return reply(res, action === 'edit' ? 200 : 201, { id: body.id });
  }
  if (req.method === 'POST' && (action === 'hide' || action === 'restore')) {
    const { id } = await readJson(req, 1024);
    if (typeof id !== 'string') error(404, 'Объявление не найдено.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const item = db.prepare('SELECT price FROM listing WHERE id = ?').get(id);
      if (!item) error(404, 'Объявление не найдено.');
      if (action === 'restore') verifyListingPrice(item.price);
      if (!db.prepare('UPDATE listing SET published = ? WHERE id = ?').run(Number(action === 'restore'), id).changes) {
        error(404, 'Объявление не найдено.');
      }
      if (action === 'restore') {
        db.prepare("UPDATE listing_details SET metadata = json_remove(metadata, '$.draft') WHERE listing_id = ?").run(id);
      }
      db.exec('COMMIT');
    } catch (issue) {
      db.exec('ROLLBACK');
      throw issue;
    }
    return reply(res, 200, { ok: true });
  }
  error(404, 'Страница не найдена.');
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  res.setHeader('Content-Security-Policy', policy);
  try {
    const { pathname: path } = new URL(req.url, 'http://local');
    if (path.startsWith('/api/') || (path.startsWith(adminPath + '/') && path !== adminPath + '/client.mjs')) {
      return await api(req, res, path);
    }
    if (!['GET', 'HEAD'].includes(req.method)) error(405, 'Метод не поддерживается.');
    if (path.startsWith('/uploads/')) return sendPhoto(req, res, path.slice(9));
    if (path.startsWith('/part/')) {
      const id = path.match(partPath)?.[1];
      const item = listProducts().items.find((entry) => entry.id === id);
      const template = await readFile(resolve(root, 'public/part.html'), 'utf8');
      const body = renderPart(template, item, configuredOrigin || 'http://' + req.headers.host);
      res.writeHead(item ? 200 : 404, { 'Content-Type': fileTypes['.html'], 'Cache-Control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    const filename = path === '/' ? '/index.html' : path === adminPath ? '/admin.html' : path === adminPath + '/client.mjs' ? '/admin.mjs' : assets.has(path) ? path : null;
    if (!filename) error(404, 'Страница не найдена.');
    let body = await readFile(resolve(root, 'public', '.' + filename));
    if (filename === '/admin.html') {
      res.setHeader('Content-Security-Policy', policy.replace('data:;', 'data: blob:;'));
      body = Buffer.from(body.toString().replace('ADMIN_CLIENT', adminPath + '/client.mjs'));
    }
    if (path.startsWith(adminPath)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.writeHead(200, { 'Content-Type': fileTypes[extname(filename)], 'Content-Length': body.length, 'Cache-Control': filename.endsWith('.html') ? 'no-store' : 'public, max-age=300' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (issue) {
    if (!issue.status) console.error(issue);
    if (!res.headersSent) reply(res, issue.status || 500, { error: issue.status ? issue.message : 'Ошибка сервера. Попробуйте ещё раз.', field: issue.field });
  }
});

server.requestTimeout = 30_000;
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log('JUST SCOOTER SHOP запущен на порту ' + server.address().port);
});
