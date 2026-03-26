<?php
require_once 'config.php';
session_start();

if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();

// Получаем статистику
if (isset($_GET['stats'])) {
    $stmt = $pdo->query("
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN telegram_id IS NOT NULL AND telegram_id != 0 THEN 1 ELSE 0 END) as with_telegram,
            SUM(CASE WHEN telegram_id IS NULL OR telegram_id = 0 THEN 1 ELSE 0 END) as without_telegram
        FROM players
    ");
    echo json_encode($stmt->fetch());
    exit;
}

// Получаем список игроков с Telegram ID
$stmt = $pdo->query("
    SELECT 
        id,
        telegram_id,
        COALESCE(telegram_username, '') as username,
        nickname,
        name,
        points,
        bounty,
        tournaments_played
    FROM players 
    WHERE telegram_id IS NOT NULL AND telegram_id != 0
    ORDER BY nickname
");
echo json_encode($stmt->fetchAll());