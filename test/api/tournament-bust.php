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
$playerId = $data['player_id'] ?? 0;

if (!$sessionId || !$playerId) {
    http_response_code(400);
    echo json_encode(['error' => 'session_id and player_id required']);
    exit;
}

try {
    $pdo->beginTransaction();
    
    // Отмечаем вылет
    $stmt = $pdo->prepare("
        UPDATE tournament_seating 
        SET eliminated = TRUE, 
            eliminated_at = NOW(),
            table_number = NULL,
            seat_number = NULL
        WHERE session_id = ? AND player_id = ?
    ");
    $stmt->execute([$sessionId, $playerId]);
    
    // Обновляем статус в регистрации
    $stmt = $pdo->prepare("
    UPDATE registrations r
    JOIN tournaments t ON t.id = r.tournament_id
    JOIN tournament_sessions ts ON ts.tournament_id = t.id
    SET r.seat_status = 'eliminated'  // было session_status
    WHERE ts.id = ? AND r.player_id = ?
    ");
    $stmt->execute([$sessionId, $playerId]);
    
    // Пересчитываем места для всех выбывших
    $stmt = $pdo->prepare("
        SELECT player_id 
        FROM tournament_seating 
        WHERE session_id = ? AND eliminated = TRUE
        ORDER BY eliminated_at ASC
    ");
    $stmt->execute([$sessionId]);
    $elims = $stmt->fetchAll(PDO::FETCH_COLUMN);
    
    $totalPlayers = count($elims);
    foreach ($elims as $index => $pid) {
        $place = $totalPlayers - $index;
        $pdo->prepare("
            UPDATE tournament_seating 
            SET place = ? 
            WHERE session_id = ? AND player_id = ?
        ")->execute([$place, $sessionId, $pid]);
    }
    
    $pdo->commit();
    
    echo json_encode(['success' => true]);
    
} catch (Exception $e) {
    $pdo->rollBack();
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}