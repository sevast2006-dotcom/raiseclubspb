<?php
require_once 'config.php';
session_start();

$pdo = getDB();
$tournamentId = $_GET['tournament_id'] ?? 0;
$playerId = $_GET['player_id'] ?? 0;

if (!$tournamentId) {
    http_response_code(400);
    echo json_encode(['error' => 'tournament_id required']);
    exit;
}

try {
    // Получаем информацию о турнире и сессии
    $stmt = $pdo->prepare("
        SELECT 
            t.*,
            ts.id as session_id,
            ts.status as session_status,
            ts.started_at
        FROM tournaments t
        LEFT JOIN tournament_sessions ts ON ts.tournament_id = t.id AND ts.status = 'active'
        WHERE t.id = ?
    ");
    $stmt->execute([$tournamentId]);
    $tournament = $stmt->fetch();
    
    $result = [
        'tournament' => $tournament,
        'session_active' => $tournament && $tournament['session_status'] === 'active',
        'can_take_seat' => false,
        'registration' => null
    ];
    
    // Если есть player_id, получаем его регистрацию
    if ($playerId) {
        $stmt = $pdo->prepare("
            SELECT r.*, ts.table_number, ts.seat_number
            FROM registrations r
            LEFT JOIN tournament_seating ts ON ts.session_id = ? AND ts.player_id = r.player_id
            WHERE r.tournament_id = ? AND r.player_id = ?
        ");
        $stmt->execute([$tournament['session_id'] ?? 0, $tournamentId, $playerId]);
        $reg = $stmt->fetch();
        
        if ($reg) {
            $result['registration'] = $reg;
            // Можно занять место если турнир активен, игрок зарегистрирован и еще не посажен
            $result['can_take_seat'] = (
                $tournament['session_status'] === 'active' && 
                $reg['table_number'] === null &&
                $reg['seat_status'] !== 'waiting_for_seat'
            );
        }
    }
    
    echo json_encode($result);
    
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}