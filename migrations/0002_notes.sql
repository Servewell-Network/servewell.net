-- Notes on words of the Bible and of other notes. See docs/notes.md.

-- A note's columns are its working copy. published_json is the copy that visitors see, so a published note
-- stays as it is while a changed copy waits for a moderator.
CREATE TABLE notes (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  author_user_id TEXT,
  link_text TEXT NOT NULL CHECK (length(link_text) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 12000),
  words_json TEXT NOT NULL CHECK (json_valid(words_json)),
  next_word INTEGER NOT NULL CHECK (next_word > 0),
  context_json TEXT NOT NULL CHECK (json_valid(context_json)),
  tags_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags_json)),
  is_correction INTEGER NOT NULL DEFAULT 0 CHECK (is_correction IN (0, 1)),
  is_agreement INTEGER NOT NULL DEFAULT 0 CHECK (is_agreement IN (0, 1)),
  attribution TEXT,
  attribution_url TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'proposed', 'scheduled', 'published', 'rejected')),
  publish_after INTEGER,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  published_json TEXT CHECK (published_json IS NULL OR json_valid(published_json)),
  published_at INTEGER,
  consent_version TEXT,
  consent_at INTEGER,
  moderator_user_id TEXT,
  moderation_notes TEXT,
  import_key TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (status <> 'scheduled' OR publish_after IS NOT NULL),
  FOREIGN KEY (author_user_id) REFERENCES auth_users(id),
  FOREIGN KEY (moderator_user_id) REFERENCES auth_users(id)
);
CREATE INDEX idx_notes_author ON notes(author_user_id, updated_at);
CREATE INDEX idx_notes_status ON notes(status, publish_after, updated_at);

-- The words that lead to a note. page is a chapter ("Jhn3") or the id of a note ("n-…").
-- from_context rows come from the note's own quotation. The others were added with "Use existing note page".
CREATE TABLE note_links (
  id TEXT PRIMARY KEY NOT NULL,
  note_id TEXT NOT NULL,
  page TEXT NOT NULL,
  words_json TEXT NOT NULL CHECK (json_valid(words_json)),
  from_context INTEGER NOT NULL DEFAULT 0 CHECK (from_context IN (0, 1)),
  proposer_user_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('proposed', 'published', 'rejected')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
  FOREIGN KEY (proposer_user_id) REFERENCES auth_users(id)
);
CREATE INDEX idx_note_links_page ON note_links(page, status);
CREATE INDEX idx_note_links_note ON note_links(note_id);
CREATE INDEX idx_note_links_proposer ON note_links(proposer_user_id, page);

-- Every submitted or published copy, so that a moderator's changes can be seen and undone.
CREATE TABLE note_revisions (
  note_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  editor_user_id TEXT,
  action TEXT NOT NULL,
  copy_json TEXT NOT NULL CHECK (json_valid(copy_json)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (note_id, revision, action),
  FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
);

-- Files still to be written to notes.servewell.net: "note:<id>" or "index:<page>".
CREATE TABLE note_publish_queue (
  item TEXT PRIMARY KEY NOT NULL,
  queued_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
