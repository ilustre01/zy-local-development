<?php
declare(strict_types=1);

namespace ZyLocal\Database;

use PDO;
use PDOException;

final class Connection
{
    private static ?PDO $pdo = null;

    public static function get(): PDO
    {
        if (self::$pdo instanceof PDO) {
            return self::$pdo;
        }

        $host = getenv('ZY_DB_HOST') ?: '127.0.0.1';
        $port = getenv('ZY_DB_PORT') ?: '3306';
        $database = getenv('ZY_DB_NAME') ?: 'zy_local';
        $username = getenv('ZY_DB_USER') ?: 'root';
        $password = getenv('ZY_DB_PASSWORD');

        if ($password === false) {
            throw new PDOException('Database credentials are not configured.');
        }

        $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $database);
        self::$pdo = new PDO($dsn, $username, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);

        return self::$pdo;
    }
}
