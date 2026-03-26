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
        echo json_encode(['error' => 'Tournament not started']);
        exit;
    }
    
    // Проверяем, зарегистрирован ли игрок
    $stmt = $pdo->prepare("
        SELECT id FROM registrations 
        WHERE tournament_id = ? AND player_id = ?
    ");
    $stmt->execute([$tournamentId, $playerId]);
    
    if (!$stmt->fetch()) {
        http_response_code(403);
        echo json_encode(['error' => 'Not registered']);
        exit;
    }
    
    // Проверяем, не посажен ли уже
    $stmt = $pdo->prepare("
        SELECT id FROM tournament_seating 
        WHERE session_id = ? AND player_id = ?
    ");
    $stmt->execute([$session['id'], $playerId]);
    
    if ($stmt->fetch()) {
        echo json_encode([
            'success' => true,
            'already_seated' => true,
            'message' => 'You are already seated'
        ]);
        exit;
    }
    
    // Отмечаем в регистрации, что игрок хочет занять место
    // Можно создать отдельное поле или таблицу для очереди на посадку
    // Но пока просто возвращаем успех - админ увидит в списке
    
    echo json_encode([
        'success' => true,
        'message' => 'You can now take your seat',
        'session_id' => $session['id']
    ]);
    
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}