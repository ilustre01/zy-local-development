<?php
declare(strict_types=1);

namespace ZyLocal\Repositories;

use PDO;

final class ModuleRepository
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    /** @return array<int, array<string, mixed>> */
    public function allEnabled(): array
    {
        $statement = $this->pdo->prepare(
            'SELECT slug, name, description, is_enabled FROM modules WHERE is_enabled = :enabled ORDER BY sort_order, name'
        );
        $statement->execute(['enabled' => 1]);

        return $statement->fetchAll();
    }
}
