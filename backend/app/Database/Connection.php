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
        $portValue = getenv('ZY_DB_PORT');
        $port = ($portValue !== false && $portValue !== '') ? $portValue : '3306';
        $database = getenv('ZY_DB_NAME') ?: 'zy_local';
        $username = getenv('ZY_DB_USER') ?: 'root';
        $password = getenv('ZY_DB_PASSWORD');

        // XAMPP/MariaDB commonly uses an empty local root password by default.
        // A configured password is still passed unchanged to PDO.
        if ($password === false) {
            $password = '';
        }

        if (
            !preg_match('/^[A-Za-z0-9_.:-]+$/', $host)
            || !ctype_digit($port)
            || (int) $port < 1
            || (int) $port > 65535
            || !preg_match('/^[A-Za-z0-9_]+$/', $database)
        ) {
            throw new PDOException('Invalid local database connection settings.');
        }

        $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $database);
        self::$pdo = new PDO($dsn, $username, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_TIMEOUT => 5,
        ]);

        return self::$pdo;
    }
}
