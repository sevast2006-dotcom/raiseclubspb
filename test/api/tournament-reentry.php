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
$action = $data['action'] ?? ''; // 'add' или 'remove'

if (!$sessionId || !$playerId || !$action) {
    http_response_code(400);
    echo json_encode(['error' => 'session_id, player_id and action required']);
    exit;
}

try {
    if ($action === 'add') {
        $stmt = $pdo->prepare("
            UPDATE tournament_seating 
            SET reentries = reentries + 1,
                eliminated = FALSE,
                eliminated_at = NULL
            WHERE session_id = ? AND player_id = ?
        ");
    } else {
        $stmt = $pdo->prepare("
            UPDATE tournament_seating 
            SET reentries = GREATEST(0, reentries - 1)
            WHERE session_id = ? AND player_id = ?
        ");
    }
    
    $stmt->execute([$sessionId, $playerId]);
    
    echo json_encode(['success' => true]);
    
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}