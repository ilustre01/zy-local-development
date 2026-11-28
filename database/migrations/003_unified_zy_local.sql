-- ZY LOCAL canonical application schema migration (MariaDB/MySQL, forward-only).
-- Canonical identity/auth tables: `user`, `session`, `account`, `verification` (Better Auth).
-- Existing legacy `users`, `user_roles`, and `activity_logs` tables are intentionally retained;
-- no legacy rows are copied, changed, or deleted by this migration.
-- Review INFORMATION_SCHEMA and take a backup before applying to an existing installation.

CREATE TABLE IF NOT EXISTS auth_bootstrap (
  singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  initialized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_auth_bootstrap_singleton CHECK (singleton_id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO auth_bootstrap (singleton_id, initialized) VALUES (1, FALSE);

INSERT IGNORE INTO roles (name, description, is_system) VALUES
  ('SUPER_ADMIN', 'Propietario principal autorizado de ZY LOCAL', TRUE),
  ('ADMIN', 'Administrador delegado con permisos limitados', TRUE),
  ('USER', 'Usuario autenticado de ZY LOCAL', TRUE);

UPDATE roles SET name = 'USER' WHERE name = 'user';

INSERT IGNORE INTO permissions (permission_key, description) VALUES
  ('admin.dashboard.read', 'Consultar el panel maestro'),
  ('admin.users.read', 'Consultar usuarios'),
  ('admin.users.manage', 'Suspender y reactivar usuarios'),
  ('admin.administrators.manage', 'Delegar permisos administrativos'),
  ('admin.modules.read', 'Consultar los módulos'),
  ('admin.modules.manage', 'Activar o desactivar módulos'),
  ('admin.settings.read', 'Consultar configuración segura'),
  ('admin.settings.manage', 'Modificar preferencias globales permitidas'),
  ('admin.services.read', 'Consultar el estado de servicios'),
  ('admin.audit.read', 'Consultar registros de auditoría'),
  ('admin.database.read', 'Consultar diagnósticos de la base de datos'),
  ('admin.applications.read', 'Consultar el inventario de aplicaciones'),
  ('admin.applications.manage', 'Administrar el inventario de aplicaciones'),
  ('admin.backups.read', 'Consultar el estado de respaldos');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles CROSS JOIN permissions
WHERE roles.name = 'SUPER_ADMIN';

INSERT IGNORE INTO modules (slug, name, description, sort_order) VALUES
  ('home', 'ZY HOME', 'Panel principal', 1),
  ('games', 'ZY GAMES', 'Juegos y servidores LAN', 2),
  ('cinema', 'ZY CINEMA', 'Biblioteca multimedia', 3),
  ('music', 'ZY MUSIC', 'Biblioteca musical', 4),
  ('files', 'ZY FILES', 'Archivos privados', 5),
  ('apps', 'ZY APPS', 'Aplicaciones locales', 6),
  ('web', 'ZY WEB', 'Aplicaciones web locales', 7),
  ('library', 'ZY LIBRARY', 'Biblioteca digital', 8),
  ('network', 'ZY NETWORK', 'Administración de red', 9),
  ('control', 'ZY CONTROL', 'Administración central', 10),
  ('backup', 'ZY BACKUP', 'Copias de seguridad', 11);

UPDATE modules SET name = CASE slug
  WHEN 'home' THEN 'ZY HOME'
  WHEN 'games' THEN 'ZY GAMES'
  WHEN 'cinema' THEN 'ZY CINEMA'
  WHEN 'music' THEN 'ZY MUSIC'
  WHEN 'files' THEN 'ZY FILES'
  WHEN 'apps' THEN 'ZY APPS'
  WHEN 'web' THEN 'ZY WEB'
  WHEN 'library' THEN 'ZY LIBRARY'
  WHEN 'network' THEN 'ZY NETWORK'
  WHEN 'control' THEN 'ZY CONTROL'
  WHEN 'backup' THEN 'ZY BACKUP'
  ELSE name
END
WHERE (slug = 'home' AND name = 'ZY Home')
   OR (slug = 'games' AND name = 'ZY Games')
   OR (slug = 'cinema' AND name = 'ZY Cinema')
   OR (slug = 'music' AND name = 'ZY Music')
   OR (slug = 'files' AND name = 'ZY Files')
   OR (slug = 'apps' AND name = 'ZY Apps')
   OR (slug = 'web' AND name = 'ZY Web')
   OR (slug = 'library' AND name = 'ZY Library')
   OR (slug = 'network' AND name = 'ZY Network')
   OR (slug = 'control' AND name = 'ZY Control')
   OR (slug = 'backup' AND name = 'ZY Backup');

CREATE TABLE IF NOT EXISTS admin_user_controls (
  user_id VARCHAR(36) NOT NULL PRIMARY KEY,
  status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  updated_by VARCHAR(36) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_admin_user_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_user_permissions (
  user_id VARCHAR(36) NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  granted_by VARCHAR(36) NOT NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, permission_id),
  INDEX idx_admin_user_permission_id (permission_id),
  CONSTRAINT fk_admin_user_permission_permission FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_user_modules (
  user_id VARCHAR(36) NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  granted_by VARCHAR(36) NOT NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, module_id),
  INDEX idx_admin_user_module_id (module_id),
  CONSTRAINT fk_admin_user_module_module FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_user_id VARCHAR(36) NULL,
  actor_email VARCHAR(255) NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NULL,
  entity_id VARCHAR(255) NULL,
  result ENUM('success', 'denied', 'failure') NOT NULL DEFAULT 'success',
  details JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_admin_audit_created (created_at),
  INDEX idx_admin_audit_actor (actor_user_id, created_at),
  INDEX idx_admin_audit_entity (entity_type, entity_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_applications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  app_type VARCHAR(80) NOT NULL,
  url VARCHAR(500) NULL,
  status ENUM('installed', 'disabled', 'error') NOT NULL DEFAULT 'installed',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_admin_applications_status (status),
  UNIQUE KEY uq_admin_applications_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
