const objectChunkSize = 192 * 1024;

function encodeBytes(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

class D1ObjectStore {
  constructor(database) {
    this.db = typeof database.withSession === 'function' ? database.withSession('first-primary') : database;
  }

  async head(key) {
    const row = await this.db.prepare('SELECT version, content_type FROM objects WHERE key = ?').bind(key).first();
    return row && { etag: row.version, httpMetadata: { contentType: row.content_type } };
  }

  async get(key) {
    const { results } = await this.db.prepare(`SELECT objects.version, objects.content_type, object_parts.content
      FROM objects JOIN object_parts USING (key, version)
      WHERE objects.key = ? ORDER BY object_parts.part`).bind(key).all();
    if (!results.length) return null;
    const metadata = results[0];
    const blob = new Blob(results.map((row) => decode(row.content)), { type: metadata.content_type });
    return {
      etag: metadata.version,
      httpMetadata: { contentType: metadata.content_type },
      body: blob.stream(),
      json: async () => JSON.parse(await blob.text())
    };
  }

  async put(key, value, options = {}) {
    const version = crypto.randomUUID();
    const contentType = options.httpMetadata?.contentType || 'application/octet-stream';
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    let update;
    if (options.onlyIf?.etagMatches) {
      update = this.db.prepare('UPDATE objects SET version = ?, content_type = ? WHERE key = ? AND version = ?')
        .bind(version, contentType, key, options.onlyIf.etagMatches);
    } else {
      const conflict = options.onlyIf?.etagDoesNotMatch === '*' ? 'DO NOTHING' :
        'DO UPDATE SET version = excluded.version, content_type = excluded.content_type';
      update = this.db.prepare('INSERT INTO objects VALUES (?, ?, ?) ON CONFLICT(key) ' + conflict).bind(key, version, contentType);
    }
    const addPart = this.db.prepare(`INSERT INTO object_parts (key, version, part, content)
      SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM objects WHERE key = ? AND version = ?)`);
    const statements = [update];
    for (let offset = 0; offset < Math.max(bytes.length, 1); offset += objectChunkSize) {
      const chunk = encodeBytes(bytes.subarray(offset, offset + objectChunkSize));
      statements.push(addPart.bind(key, version, offset / objectChunkSize, chunk, key, version));
    }
    statements.push(this.db.prepare(`DELETE FROM object_parts WHERE key = ?
      AND version <> (SELECT version FROM objects WHERE key = ?)`).bind(key, key));
    const [result] = await this.db.batch(statements);
    return result.meta.changes ? { etag: version } : null;
  }
}
