CREATE TABLE contact_lists (
  id TEXT PRIMARY KEY NOT NULL,
  owner_user_id TEXT NOT NULL UNIQUE,
  contact_template_id TEXT NOT NULL,
  contact_template_version INTEGER NOT NULL CHECK (contact_template_version > 0),
  contact_schema_id TEXT NOT NULL UNIQUE,
  group_template_id TEXT NOT NULL,
  group_template_version INTEGER NOT NULL CHECK (group_template_version > 0),
  group_schema_id TEXT NOT NULL UNIQUE,
  list_revision INTEGER NOT NULL DEFAULT 0 CHECK (list_revision >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (id, owner_user_id),
  FOREIGN KEY (owner_user_id) REFERENCES auth_users(id)
);

CREATE TABLE contact_local_schemas (
  id TEXT PRIMARY KEY NOT NULL,
  list_id TEXT NOT NULL,
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json)),
  FOREIGN KEY (list_id) REFERENCES contact_lists(id)
);

CREATE TABLE contact_mutation_limits (
  owner_user_id TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  mutation_count INTEGER NOT NULL CHECK (mutation_count >= 0),
  FOREIGN KEY (owner_user_id) REFERENCES auth_users(id)
);

CREATE TABLE contacts (
  id TEXT PRIMARY KEY NOT NULL,
  list_id TEXT NOT NULL,
  unique_name TEXT NOT NULL,
  normalized_unique_name TEXT NOT NULL CHECK (length(normalized_unique_name) > 0),
  casual_name TEXT,
  birthdate TEXT,
  other_notes TEXT,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (list_id, id),
  FOREIGN KEY (list_id) REFERENCES contact_lists(id)
);

CREATE UNIQUE INDEX idx_contacts_active_unique_name ON contacts(list_id, normalized_unique_name) WHERE deleted_at IS NULL;
CREATE INDEX idx_contacts_trash ON contacts(list_id, deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE contact_trash (
  list_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  group_ids_json TEXT NOT NULL CHECK (json_valid(group_ids_json)),
  friend_ids_json TEXT NOT NULL CHECK (json_valid(friend_ids_json)),
  PRIMARY KEY (list_id, contact_id),
  FOREIGN KEY (list_id, contact_id) REFERENCES contacts(list_id, id) ON DELETE CASCADE
);

CREATE TABLE contact_retired_ids (
  list_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  retired_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, contact_id),
  FOREIGN KEY (list_id) REFERENCES contact_lists(id)
);

CREATE TABLE contact_groups (
  id TEXT PRIMARY KEY NOT NULL,
  list_id TEXT NOT NULL,
  group_name TEXT NOT NULL,
  normalized_group_name TEXT NOT NULL CHECK (length(normalized_group_name) > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (list_id, id),
  UNIQUE (list_id, normalized_group_name),
  FOREIGN KEY (list_id) REFERENCES contact_lists(id)
);

CREATE TABLE contact_group_members (
  list_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  PRIMARY KEY (group_id, contact_id),
  FOREIGN KEY (list_id, group_id) REFERENCES contact_groups(list_id, id),
  FOREIGN KEY (list_id, contact_id) REFERENCES contacts(list_id, id)
);

CREATE TABLE contact_friends (
  list_id TEXT NOT NULL,
  contact_low_id TEXT NOT NULL,
  contact_high_id TEXT NOT NULL,
  PRIMARY KEY (contact_low_id, contact_high_id),
  CHECK (contact_low_id < contact_high_id),
  FOREIGN KEY (list_id, contact_low_id) REFERENCES contacts(list_id, id),
  FOREIGN KEY (list_id, contact_high_id) REFERENCES contacts(list_id, id)
);

CREATE TABLE contact_note_refs (
  list_id TEXT NOT NULL,
  from_contact_id TEXT NOT NULL,
  to_contact_id TEXT NOT NULL,
  PRIMARY KEY (list_id, from_contact_id, to_contact_id),
  FOREIGN KEY (list_id, from_contact_id) REFERENCES contacts(list_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_contact_note_refs_target ON contact_note_refs(list_id, to_contact_id);

CREATE TABLE contact_popover_notes (
  id TEXT PRIMARY KEY NOT NULL,
  list_id TEXT NOT NULL,
  target_contact_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) > 0),
  is_private INTEGER NOT NULL DEFAULT 0 CHECK (is_private IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (list_id, id),
  FOREIGN KEY (list_id, target_contact_id) REFERENCES contacts(list_id, id),
  FOREIGN KEY (list_id, author_user_id) REFERENCES contact_lists(id, owner_user_id)
);

CREATE INDEX idx_contact_popover_notes_target ON contact_popover_notes(list_id, target_contact_id, created_at, id);
CREATE INDEX idx_contact_popover_notes_author ON contact_popover_notes(author_user_id, list_id, target_contact_id);

CREATE TABLE contact_reservations (
  list_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tab_id TEXT NOT NULL,
  lease_id TEXT NOT NULL,
  lease_until INTEGER NOT NULL,
  heartbeat_at INTEGER NOT NULL,
  revision_on_acquire INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, contact_id),
  FOREIGN KEY (list_id, contact_id) REFERENCES contacts(list_id, id) ON DELETE CASCADE,
  FOREIGN KEY (list_id, user_id) REFERENCES contact_lists(id, owner_user_id)
);

CREATE INDEX idx_contact_reservations_user ON contact_reservations(list_id, user_id, lease_until);