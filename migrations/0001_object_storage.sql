CREATE TABLE IF NOT EXISTS objects (
  key TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  content_type TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS object_parts (
  key TEXT NOT NULL,
  version TEXT NOT NULL,
  part INTEGER NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (key, version, part)
);
