import {
  pgSchema,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  jsonb,
  bigserial,
  inet,
  index,
  integer,
  real,
} from 'drizzle-orm/pg-core';

export const scadaApp = pgSchema('scada_app');

export const userRole = scadaApp.enum('user_role', ['admin', 'designer', 'viewer']);

export const users = scadaApp.table('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: varchar('username', { length: 100 }).unique().notNull(),
  email: varchar('email', { length: 255 }).unique().notNull(),
  passwordHash: text('password_hash').notNull(),
  displayName: varchar('display_name', { length: 255 }),
  role: userRole('role').notNull().default('viewer'),
  isActive: boolean('is_active').notNull().default(true),
  isKiosk: boolean('is_kiosk').notNull().default(false),
  preferences: jsonb('preferences').notNull().default({}),
  lastLogin: timestamp('last_login', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = scadaApp.table('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, {
    onDelete: 'cascade',
  }),
  token: text('token').unique().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = scadaApp.table(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id').references(() => users.id),
    action: varchar('action', { length: 50 }).notNull(),
    resourceType: varchar('resource_type', { length: 50 }).notNull(),
    resourceId: uuid('resource_id'),
    details: jsonb('details').default({}),
    ipAddress: inet('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byUser: index('idx_audit_log_user').on(t.userId),
    byResource: index('idx_audit_log_resource').on(t.resourceType, t.resourceId),
    byCreated: index('idx_audit_log_created').on(t.createdAt.desc()),
  }),
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type AuditLog = typeof auditLog.$inferSelect;

export const displays = scadaApp.table('displays', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 255 }).unique().notNull(),
  description: text('description'),
  diagramUrl: text('diagram_url'),
  /* repurposed as canvas dimensions — default 1920×1080 set on display creation */
  diagramWidth: integer('diagram_width'),
  diagramHeight: integer('diagram_height'),
  canvasConfig: jsonb('canvas_config').notNull().default({}),
  refreshInterval: integer('refresh_interval').notNull().default(10),
  parentId: uuid('parent_id'),
  displayGroup: varchar('display_group', { length: 255 }),
  sortOrder: integer('sort_order').notNull().default(0),
  navLinks: jsonb('nav_links').notNull().default([]),
  status: varchar('status', { length: 20 }).notNull().default('draft'),
  publishedSnapshot: jsonb('published_snapshot'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by').references(() => users.id),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/* DEPRECATED: superseded by display_uploads + ImageNode elements. Left in place for existing data. */
export const displayLayers = scadaApp.table('display_layers', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  diagramUrl: text('diagram_url').notNull(),
  diagramFormat: varchar('diagram_format', { length: 20 }).notNull().default('svg'),
  layerOrder: integer('layer_order').notNull().default(0),
  isBase: boolean('is_base').notNull().default(false),
  visibleDefault: boolean('visible_default').notNull().default(true),
  opacity: real('opacity').notNull().default(1.0),
  colorTint: varchar('color_tint', { length: 7 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Display = typeof displays.$inferSelect;
export type NewDisplay = typeof displays.$inferInsert;
export type DisplayLayer = typeof displayLayers.$inferSelect;
export type NewDisplayLayer = typeof displayLayers.$inferInsert;

export const displayUploads = scadaApp.table('display_uploads', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  fileId: varchar('file_id', { length: 255 }).notNull(),
  format: varchar('format', { length: 10 }).notNull(),
  width: integer('width'),
  height: integer('height'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DisplayUpload = typeof displayUploads.$inferSelect;
export type NewDisplayUpload = typeof displayUploads.$inferInsert;

export const displayElements = scadaApp.table('display_elements', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  elementType: varchar('element_type', { length: 50 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  width: real('width').notNull(),
  height: real('height').notNull(),
  zIndex: integer('z_index').notNull().default(1),
  label: text('label'),
  style: jsonb('style').notNull().default({}),
  uploadId: uuid('upload_id').references(() => displayUploads.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const displayConnectors = scadaApp.table('display_connectors', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  sourceId: uuid('source_id').notNull(),
  targetId: uuid('target_id').notNull(),
  sourceHandle: varchar('source_handle', { length: 20 }),
  targetHandle: varchar('target_handle', { length: 20 }),
  label: text('label'),
  style: jsonb('style').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DisplayElement = typeof displayElements.$inferSelect;
export type NewDisplayElement = typeof displayElements.$inferInsert;
export type DisplayConnector = typeof displayConnectors.$inferSelect;
export type NewDisplayConnector = typeof displayConnectors.$inferInsert;

export const dataSources = scadaApp.table('data_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  host: varchar('host', { length: 255 }).notNull(),
  port: integer('port').notNull().default(5432),
  database: varchar('database', { length: 255 }).notNull(),
  schema: varchar('schema', { length: 255 }).notNull().default('public'),
  username: varchar('username', { length: 255 }).notNull(),
  passwordEnc: text('password_enc').notNull(),
  sslMode: varchar('ssl_mode', { length: 20 }).notNull().default('require'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tags = scadaApp.table('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  label: varchar('label', { length: 255 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  thresholds: jsonb('thresholds').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tagBindings = scadaApp.table('tag_bindings', {
  id: uuid('id').primaryKey().defaultRandom(),
  tagId: uuid('tag_id')
    .unique()
    .references(() => tags.id, { onDelete: 'cascade' })
    .notNull(),
  dataSourceId: uuid('data_source_id')
    .references(() => dataSources.id, { onDelete: 'restrict' })
    .notNull(),
  queryBuilder: jsonb('query_builder'),
  queryMode: varchar('query_mode', { length: 20 }).notNull().default('builder'),
  queryText: text('query_text'),
  transform: jsonb('transform'),
  unitConfig: jsonb('unit_config'),
  enumMap: jsonb('enum_map'),
  maxAgeMinutes: integer('max_age_minutes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DataSource = typeof dataSources.$inferSelect;
export type NewDataSource = typeof dataSources.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type TagBinding = typeof tagBindings.$inferSelect;
export type NewTagBinding = typeof tagBindings.$inferInsert;
