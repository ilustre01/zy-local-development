CREATE TABLE IF NOT EXISTS `user` (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  emailVerified BOOLEAN NOT NULL DEFAULT FALSE,
  image TEXT NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  username VARCHAR(191) NULL UNIQUE,
  displayUsername VARCHAR(191) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `session` (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  expiresAt DATETIME NOT NULL,
  token VARCHAR(255) NOT NULL UNIQUE,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  ipAddress VARCHAR(45) NULL,
  userAgent TEXT NULL,
  userId VARCHAR(36) NOT NULL,
  INDEX idx_auth_session_user (userId),
  INDEX idx_auth_session_expiry (expiresAt),
  CONSTRAINT fk_auth_session_user FOREIGN KEY (userId) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS account (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  accountId VARCHAR(255) NOT NULL,
  providerId VARCHAR(255) NOT NULL,
  userId VARCHAR(36) NOT NULL,
  accessToken TEXT NULL,
  refreshToken TEXT NULL,
  idToken TEXT NULL,
  accessTokenExpiresAt DATETIME NULL,
  refreshTokenExpiresAt DATETIME NULL,
  scope TEXT NULL,
  password TEXT NULL,
  createdAt DATETIME NOT NULL,
  updatedAt DATETIME NOT NULL,
  INDEX idx_auth_account_user (userId),
  UNIQUE KEY uq_auth_account_provider (providerId, accountId),
  CONSTRAINT fk_auth_account_user FOREIGN KEY (userId) REFERENCES `user`(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verification (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  identifier VARCHAR(255) NOT NULL,
  value TEXT NOT NULL,
  expiresAt DATETIME NOT NULL,
  createdAt DATETIME NULL,
  updatedAt DATETIME NULL,
  INDEX idx_auth_verification_identifier (identifier),
  INDEX idx_auth_verification_expiry (expiresAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO roles (name, description, is_system) VALUES
  ('SUPER_ADMIN', 'Propietario principal de ZY LOCAL', TRUE),
  ('ADMIN', 'Administrador con permisos delegados', TRUE),
  ('USER', 'Usuario autenticado de ZY LOCAL', TRUE);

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

CREATE TABLE IF NOT EXISTS auth_bootstrap (
  singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  initialized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_auth_bootstrap_singleton CHECK (singleton_id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO auth_bootstrap (singleton_id, initialized) VALUES (1, FALSE);

CREATE TABLE IF NOT EXISTS auth_user_roles (
  user_id VARCHAR(36) NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  assigned_by VARCHAR(36) NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id),
  INDEX idx_auth_user_roles_role (role_id),
  CONSTRAINT fk_auth_user_roles_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
