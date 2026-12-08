-- Designs are shared by everyone in the family: any signed-in person can open and edit any design.
CREATE TABLE IF NOT EXISTS designs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  canvas TEXT NOT NULL DEFAULT '{}',
  fonts TEXT NOT NULL DEFAULT '[]',
  thumbnail TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS designs_updated ON designs (updated_at DESC);
