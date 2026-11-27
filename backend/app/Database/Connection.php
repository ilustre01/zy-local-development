<?php
declare(strict_types=1);

namespace ZyLocal\Database;

use PDO;
use RuntimeException;
use ZyLocal\Config\Environment;

final class Connection
{
    private static ?PDO $pdo = null;

    public static function get(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }

        $host = self::requiredEnvironment('ZY_DB_HOST');
        $port = self::requiredEnvironment('ZY_DB_PORT');
        $database = self::requiredEnvironment('ZY_DB_NAME');
        $username = self::requiredEnvironment('ZY_DB_USER');
        $password = self::requiredEnvironment('ZY_DB_PASSWORD', allowEmpty: true);

        if (!preg_match('/^[a-zA-Z0-9.-]+$/', $host)) {
            throw new RuntimeException('ZY_DB_HOST contains invalid characters.');
        }
        if (!ctype_digit($port) || (int) $port < 1 || (int) $port > 65535) {
            throw new RuntimeException('ZY_DB_PORT must be between 1 and 65535.');
        }
        if (!preg_match('/^[a-zA-Z0-9_]+$/', $database)) {
            throw new RuntimeException('ZY_DB_NAME contains invalid characters.');
        }

        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, (int) $port, $database);
        self::$pdo = new PDO($dsn, $username, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);

        return self::$pdo;
    }

    private static function requiredEnvironment(string $name, bool $allowEmpty = false): string
    {
        $value = Environment::get($name);
        if ($value === null || (!$allowEmpty && trim($value) === '')) {
            throw new RuntimeException(sprintf('Required database setting %s is missing.', $name));
        }

        return $value;
    }
}
