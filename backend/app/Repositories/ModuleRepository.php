<?php
declare(strict_types=1);

namespace ZyLocal\Repositories;

use PDO;

final class ModuleRepository
{
    private PDO $pdo;

    public function __construct(PDO $pdo)
    {
        $this->pdo = $pdo;
    }

    /** @return array<int, array<string, mixed>> */
    public function allEnabled(): array
    {
        $statement = $this->pdo->prepare(
            'SELECT slug, name, description, is_enabled FROM modules WHERE is_enabled = :enabled ORDER BY sort_order, name'
        );
        $statement->execute(['enabled' => 1]);

        $modules = $statement->fetchAll();

        return array_map(static function (array $module): array {
            $module['is_enabled'] = (bool) $module['is_enabled'];
            return $module;
        }, $modules);
    }
}
