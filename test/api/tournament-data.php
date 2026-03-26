<?php
require_once 'config.php';
session_start();

if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();
$tournamentId = $_GET['tournament_id'] ?? 0;
$sessionId = $_GET['session_id'] ?? 0;

if (!$tournamentId) {
    http_response_code(400);
    echo json_encode(['error' => 'tournament_id required']);
    exit;
}

try {
    // Получаем сессию (активную или по ID)
    if ($sessionId) {
        $stmt = $pdo->prepare("SELECT * FROM tournament_sessions WHERE id = ? AND tournament_id = ?");
        $stmt->execute([$sessionId, $tournamentId]);
        $session = $stmt->fetch();
    } else {
        $stmt = $pdo->prepare("SELECT * FROM tournament_sessions WHERE tournament_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1");
        $stmt->execute([$tournamentId]);
        $session = $stmt->fetch();
    }
    
    // Получаем всех зарегистрированных игроков
    $stmt = $pdo->prepare("
        SELECT 
            p.id,
            p.telegram_id,
            p.nickname,
            p.name,
            p.photo_url,
            r.id as registration_id,
            r.status as registration_status,
            r.waiting_position,
            r.seat_status,
            r.created_at as registered_at,
            COALESCE(ts.reentries, 0) as reentries,
            COALESCE(ts.bounties, 0) as bounties,
            ts.table_number,
            ts.seat_number,
            ts.eliminated,
            ts.place
        FROM registrations r
        JOIN players p ON p.id = r.player_id
        LEFT JOIN tournament_seating ts ON ts.session_id = ? AND ts.player_id = p.id
        WHERE r.tournament_id = ?
        ORDER BY r.created_at ASC
    ");
    $stmt->execute([$session['id'] ?? 0, $tournamentId]);
    $players = $stmt->fetchAll();
    
    // Форматируем для админки
    $formattedPlayers = [];
    $nextNumber = 1;
    
    foreach ($players as $p) {
        $formattedPlayers[] = [
            'id' => $p['id'],
            'num' => $nextNumber++,
            'nick' => $p['nickname'] ?: $p['name'],
            'reentries' => (int)$p['reentries'],
            'bounties' => (int)$p['bounties'],
            'eliminated' => (bool)$p['eliminated'],
            'seated' => $p['table_number'] !== null,
            'table' => $p['table_number'],
            'seat' => $p['seat_number'],
            'place' => $p['place'],
            'seat_status' => $p['seat_status']
        ];
    }
    
    // Получаем настройки из сессии или используем дефолтные
    $settings = $session ? json_decode($session['settings'], true) : [
        'E' => 200,
        'entryMultiplier' => 'sqrt',
        'percentTopN' => 12,
        'tables' => 7,
        'seats' => 10,
        'initialTables' => 3,
        'bountyValue' => 50,
        'percents' => []
    ];
    
    // Получаем рассадку
    $seating = [];
    $tables = $settings['tables'] ?? 7;
    $seats = $settings['seats'] ?? 10;
    
    for ($t = 0; $t < $tables; $t++) {
        $seating[$t] = array_fill(0, $seats, null);
    }
    
    if ($session) {
        $stmt = $pdo->prepare("
            SELECT player_id, table_number, seat_number 
            FROM tournament_seating 
            WHERE session_id = ? AND eliminated = FALSE
        ");
        $stmt->execute([$session['id']]);
        
        while ($row = $stmt->fetch()) {
            $seating[$row['table_number']][$row['seat_number']] = $row['player_id'];
        }
    }
    
    // Получаем elims (выбывшие)
    $elims = [];
    if ($session) {
        $stmt = $pdo->prepare("
            SELECT player_id 
            FROM tournament_seating 
            WHERE session_id = ? AND eliminated = TRUE
            ORDER BY eliminated_at ASC
        ");
        $stmt->execute([$session['id']]);
        $elims = $stmt->fetchAll(PDO::FETCH_COLUMN);
    }
    
    echo json_encode([
        'success' => true,
        'meta' => [
            'nextNumber' => count($formattedPlayers) + 1,
            'activeTables' => $settings['initialTables'] ?? 3,
            'bustMode' => false,
            'seatRR' => 0
        ],
        'settings' => $settings,
        'players' => $formattedPlayers,
        'elims' => $elims,
        'seating' => $seating,
        'session_id' => $session['id'] ?? null
    ]);
    
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}