<?php
require_once 'config.php';
session_start();

// Только для админов
if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'POST') {
    $data = json_decode(file_get_contents('php://input'), true);
    $action = $data['action'] ?? '';
    $tournamentId = $data['tournament_id'] ?? 0;

    if (!$tournamentId) {
        http_response_code(400);
        echo json_encode(['error' => 'tournament_id required']);
        exit;
    }

    try {
        if ($action === 'start') {
            // Начинаем турнир - создаем сессию
            $stmt = $pdo->prepare("
                INSERT INTO tournament_sessions (tournament_id, status, started_at, settings) 
                VALUES (?, 'active', NOW(), ?)
            ");
            
            $settings = json_encode([
                'E' => $data['E'] ?? 200,
                'entryMultiplier' => $data['entryMultiplier'] ?? 'sqrt',
                'percentTopN' => $data['percentTopN'] ?? 12,
                'tables' => $data['tables'] ?? 7,
                'seats' => $data['seats'] ?? 10,
                'initialTables' => $data['initialTables'] ?? 3,
                'bountyValue' => $data['bountyValue'] ?? 50,
                'percents' => $data['percents'] ?? []
            ]);
            
            $stmt->execute([$tournamentId, $settings]);
            $sessionId = $pdo->lastInsertId();
            
            // Обновляем статус турнира
            $pdo->prepare("UPDATE tournaments SET status = 'active' WHERE id = ?")->execute([$tournamentId]);
            
            echo json_encode(['success' => true, 'session_id' => $sessionId]);
        }
        elseif ($action === 'finish') {
            // Завершаем турнир
            $sessionId = $data['session_id'] ?? 0;
            
            $pdo->beginTransaction();
            
            // Обновляем сессию
            $stmt = $pdo->prepare("
                UPDATE tournament_sessions 
                SET status = 'completed', ended_at = NOW() 
                WHERE id = ? AND tournament_id = ?
            ");
            $stmt->execute([$sessionId, $tournamentId]);
            
            // Обновляем статус турнира
            $pdo->prepare("UPDATE tournaments SET status = 'completed' WHERE id = ?")->execute([$tournamentId]);
            
            $pdo->commit();
            
            echo json_encode(['success' => true]);
        }
        elseif ($action === 'status') {
            // Получаем статус
            $stmt = $pdo->prepare("
                SELECT * FROM tournament_sessions 
                WHERE tournament_id = ? AND status = 'active' 
                ORDER BY id DESC LIMIT 1
            ");
            $stmt->execute([$tournamentId]);
            $session = $stmt->fetch();
            
            echo json_encode(['success' => true, 'session' => $session]);
        }
        else {
            http_response_code(400);
            echo json_encode(['error' => 'Invalid action']);
        }
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['error' => $e->getMessage()]);
    }
} else {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
}