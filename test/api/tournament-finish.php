<?php
require_once 'config.php';
session_start();

if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();
$data = json_decode(file_get_contents('php://input'), true);

$sessionId = $data['session_id'] ?? 0;
$tournamentId = $data['tournament_id'] ?? 0;

if (!$sessionId || !$tournamentId) {
    http_response_code(400);
    echo json_encode(['error' => 'session_id and tournament_id required']);
    exit;
}

function calculatePoints($settings, $entries, $place, $bounties) {
    $E = $settings['E'] ?? 200;
    $multiplier = $settings['entryMultiplier'] ?? 'sqrt';
    $bountyValue = $settings['bountyValue'] ?? 50;
    $percents = $settings['percents'] ?? [];
    
    // Множитель за входы
    if ($multiplier === 'none') {
        $mult = 1;
    } elseif ($multiplier === 'linear') {
        $mult = max(1, $entries);
    } else { // sqrt
        $mult = sqrt(max(1, $entries));
    }
    
    // Очки за место
    $placePoints = 0;
    if ($place && $place <= count($percents)) {
        $totalEntries = 0; // TODO: нужно передавать общее количество входов
        $pool = $E * $totalEntries;
        $placePoints = round($pool * ($percents[$place - 1] / 100) * $mult);
    }
    
    // Очки за баунти
    $bountyPoints = round($bounties * $bountyValue * $mult);
    
    return [
        'place_points' => $placePoints,
        'bounty_points' => $bountyPoints,
        'total' => $placePoints + $bountyPoints
    ];
}

try {
    $pdo->beginTransaction();
    
    // Получаем сессию и настройки
    $stmt = $pdo->prepare("SELECT * FROM tournament_sessions WHERE id = ?");
    $stmt->execute([$sessionId]);
    $session = $stmt->fetch();
    $settings = json_decode($session['settings'], true);
    
    // Получаем всех игроков с их результатами
    $stmt = $pdo->prepare("
        SELECT 
            ts.player_id,
            p.nickname,
            p.name,
            ts.reentries,
            ts.bounties,
            ts.place
        FROM tournament_seating ts
        JOIN players p ON p.id = ts.player_id
        WHERE ts.session_id = ?
        ORDER BY ts.place ASC
    ");
    $stmt->execute([$sessionId]);
    $results = $stmt->fetchAll();
    
    // Общее количество входов для расчета пула
    $totalEntries = 0;
    foreach ($results as $r) {
        $totalEntries += 1 + $r['reentries'];
    }
    
    // Сохраняем результаты и обновляем рейтинг игроков
    foreach ($results as $r) {
        $points = calculatePoints(
            $settings, 
            1 + $r['reentries'], 
            $r['place'], 
            $r['bounties']
        );
        
        // Сохраняем в tournament_results
        $stmt = $pdo->prepare("
            INSERT INTO tournament_results 
            (tournament_id, player_id, place, points, bounty, ko)
            VALUES (?, ?, ?, ?, ?, 0)
            ON DUPLICATE KEY UPDATE
                place = VALUES(place),
                points = VALUES(points),
                bounty = VALUES(bounty)
        ");
        $stmt->execute([
            $tournamentId,
            $r['player_id'],
            $r['place'] ?? null,
            $points['total'],
            $r['bounties']
        ]);
        
        // Обновляем общую статистику игрока
        $stmt = $pdo->prepare("
            UPDATE players 
            SET points = points + ?,
                bounty = bounty + ?,
                tournaments_played = tournaments_played + 1
            WHERE id = ?
        ");
        $stmt->execute([$points['total'], $r['bounties'], $r['player_id']]);
    }
    
    // Завершаем сессию
    $stmt = $pdo->prepare("
        UPDATE tournament_sessions 
        SET status = 'completed', ended_at = NOW() 
        WHERE id = ?
    ");
    $stmt->execute([$sessionId]);
    
    // Обновляем статус турнира
    $pdo->prepare("UPDATE tournaments SET status = 'completed' WHERE id = ?")->execute([$tournamentId]);
    
    $pdo->commit();
    
    echo json_encode(['success' => true]);
    
} catch (Exception $e) {
    $pdo->rollBack();
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}