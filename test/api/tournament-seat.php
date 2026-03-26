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
$tableNum = $data['table'] ?? null;
$seatNum = $data['seat'] ?? null;

if (!$sessionId || !$playerId) {
    http_response_code(400);
    echo json_encode(['error' => 'session_id and player_id required']);
    exit;
}

try {
    $pdo->beginTransaction();
    
    // Проверяем, не посажен ли уже
    $stmt = $pdo->prepare("SELECT id FROM tournament_seating WHERE session_id = ? AND player_id = ?");
    $stmt->execute([$sessionId, $playerId]);
    
    if ($stmt->fetch()) {
        // Обновляем существующую запись
        if ($tableNum !== null && $seatNum !== null) {
            $stmt = $pdo->prepare("
                UPDATE tournament_seating 
                SET table_number = ?, seat_number = ?, eliminated = FALSE 
                WHERE session_id = ? AND player_id = ?
            ");
            $stmt->execute([$tableNum, $seatNum, $sessionId, $playerId]);
        }
    } else {
        // Создаем новую запись
        if ($tableNum === null || $seatNum === null) {
            // Автоматический поиск места
            // Получаем настройки
            $stmt = $pdo->prepare("SELECT settings FROM tournament_sessions WHERE id = ?");
            $stmt->execute([$sessionId]);
            $settings = json_decode($stmt->fetchColumn(), true);
            
            // TODO: логика поиска свободного места
            $tableNum = 0;
            $seatNum = 0;
        }
        
        $stmt = $pdo->prepare("
            INSERT INTO tournament_seating (session_id, player_id, table_number, seat_number, reentries, bounties)
            VALUES (?, ?, ?, ?, 0, 0)
        ");
        $stmt->execute([$sessionId, $playerId, $tableNum, $seatNum]);
    }
    
    // Обновляем статус в регистрации - ИСПРАВЛЕНО: session_status -> seat_status
    $stmt = $pdo->prepare("
        UPDATE registrations r
        JOIN tournaments t ON t.id = r.tournament_id
        JOIN tournament_sessions ts ON ts.tournament_id = t.id
        SET r.seat_status = 'seated'
        WHERE ts.id = ? AND r.player_id = ?
    ");
    $stmt->execute([$sessionId, $playerId]);
    
    $pdo->commit();
    
    echo json_encode(['success' => true]);
    
} catch (Exception $e) {
    $pdo->rollBack();
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}