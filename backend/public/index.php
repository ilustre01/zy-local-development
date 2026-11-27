<?php
declare(strict_types=1);

use ZyLocal\Database\Connection;
use ZyLocal\Repositories\ModuleRepository;

spl_autoload_register(static function (string $class): void {
    $prefix = 'ZyLocal\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }

    $relative = substr($class, strlen($prefix));
    $file = dirname(__DIR__) . '/app/' . str_replace('\\', '/', $relative) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    if ($method !== 'GET') {
        http_response_code(405);
        header('Allow: GET');
        echo json_encode(['error' => 'Method not allowed'], JSON_THROW_ON_ERROR);
        exit;
    }

    if ($path === '/api/health') {
        Connection::get()->query('SELECT 1');
        echo json_encode(['status' => 'ok', 'database' => 'connected'], JSON_THROW_ON_ERROR);
        exit;
    }

    if ($path === '/api/modules') {
        $modules = (new ModuleRepository(Connection::get()))->allEnabled();
        echo json_encode(['data' => $modules], JSON_THROW_ON_ERROR);
        exit;
    }

    http_response_code(404);
    echo json_encode(['error' => 'Not found'], JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    error_log('[ZY LOCAL] API request failed: ' . $error->getMessage());
    http_response_code(503);
    echo json_encode(['error' => 'Local service unavailable'], JSON_THROW_ON_ERROR);
}
