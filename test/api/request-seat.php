<?php
require_once 'config.php';
session_start();

$pdo = getDB();
$data = json_decode(file_get_contents('php://input'), true);

$playerId = $data['player_id'] ?? 0;
$tournamentId = $data['tournament_id'] ?? 0;

if (!$playerId || !$tournamentId) {
    http_response_code(400);
    echo json_encode(['error' => 'player_id and tournament_id required']);
    exit;
}

try {
    // Проверяем, есть ли активная сессия турнира
    $stmt = $pdo->prepare("
        SELECT ts.* 
        FROM tournament_sessions ts
        WHERE ts.tournament_id = ? AND ts.status = 'active'
    ");
    $stmt->execute([$tournamentId]);
    $session = $stmt->fetch();
    
    if (!$session) {
        http_response_code(404);
        echo json_encode(['error' => 'Турнир еще не начался']);
        exit;
    }
    
    // Проверяем, зарегистрирован ли игрок
    $stmt = $pdo->prepare("
        SELECT r.id, r.seat_status, ts.table_number
        FROM registrations r
        LEFT JOIN tournament_seating ts ON ts.session_id = ? AND ts.player_id = r.player_id
        WHERE r.tournament_id = ? AND r.player_id = ?
    ");
    $stmt->execute([$session['id'], $tournamentId, $playerId]);
    $reg = $stmt->fetch();
    
    if (!$reg) {
        http_response_code(403);
        echo json_encode(['error' => 'Вы не зарегистрированы на этот турнир']);
        exit;
    }
    
    // Проверяем, не посажен ли уже
    if ($reg['table_number'] !== null) {
        echo json_encode([
            'success' => true,
            'already_seated' => true,
            'message' => 'Вы уже заняли место'
        ]);
        exit;
    }
    
    // Проверяем, не отправлен ли уже запрос
    if ($reg['seat_status'] === 'waiting_for_seat') {
        echo json_encode([
            'success' => true,
            'already_requested' => true,
            'message' => 'Запрос уже отправлен'
        ]);
        exit;
    }
    
    // Обновляем статус в регистрации
    $stmt = $pdo->prepare("
        UPDATE registrations 
        SET seat_status = 'waiting_for_seat' 
        WHERE id = ?
    ");
    $stmt->execute([$reg['id']]);
    
    echo json_encode([
        'success' => true,
        'message' => 'Запрос отправлен администратору. Подойдите к столу регистрации.',
        'session_id' => $session['id']
    ]);
    
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}