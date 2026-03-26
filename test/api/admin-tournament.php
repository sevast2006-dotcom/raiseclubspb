<?php
require_once 'config.php';
session_start();

// Проверка авторизации админа
if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// Получаем ID турнира из GET или POST
$tournamentId = $_GET['tournament_id'] ?? $_POST['tournament_id'] ?? null;

// Для PUT запросов читаем из тела
if ($method === 'PUT') {
    $input = json_decode(file_get_contents('php://input'), true);
    $tournamentId = $input['tournament_id'] ?? $tournamentId;
    $action = $input['action'] ?? '';
}

// Если это GET запрос списка турниров
if ($method === 'GET' && isset($_GET['list'])) {
    try {
        $stmt = $pdo->query("
            SELECT t.*, 
                   (SELECT COUNT(*) FROM admin_players WHERE tournament_id = t.id) as player_count 
            FROM admin_tournaments t 
            ORDER BY t.created_at DESC
        ");
        $tournaments = $stmt->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success' => true, 'tournaments' => $tournaments]);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['error' => $e->getMessage()]);
    }
    exit;
}

// Для остальных запросов нужен tournament_id
if (!$tournamentId && $method !== 'POST') {
    http_response_code(400);
    echo json_encode(['error' => 'tournament_id required']);
    exit;
}

switch ($method) {
    case 'GET':
        // Получить все данные турнира
        try {
            // Получаем настройки турнира
            $stmt = $pdo->prepare("SELECT * FROM admin_tournaments WHERE id = ?");
            $stmt->execute([$tournamentId]);
            $tournament = $stmt->fetch(PDO::FETCH_ASSOC);
            
            if (!$tournament) {
                http_response_code(404);
                echo json_encode(['error' => 'Tournament not found']);
                exit;
            }
            
            // Получаем игроков
            $stmt = $pdo->prepare("SELECT * FROM admin_players WHERE tournament_id = ? ORDER BY player_num");
            $stmt->execute([$tournamentId]);
            $players = $stmt->fetchAll(PDO::FETCH_ASSOC);
            
            // Получаем рассадку
            $stmt = $pdo->prepare("
                SELECT s.table_number, s.seat_number, s.player_id, p.player_num, p.nickname 
                FROM admin_seating s
                LEFT JOIN admin_players p ON s.player_id = p.id
                WHERE s.tournament_id = ?
                ORDER BY s.table_number, s.seat_number
            ");
            $stmt->execute([$tournamentId]);
            $seatingRows = $stmt->fetchAll(PDO::FETCH_ASSOC);
            
            // Форматируем рассадку в массив
            $settings = json_decode($tournament['settings'], true);
            $tables = $settings['tables'] ?? 6;
            $seats = $settings['seats'] ?? 10;
            
            $seating = array_fill(0, $tables, array_fill(0, $seats, null));
            foreach ($seatingRows as $row) {
                if ($row['player_id']) {
                    $seating[$row['table_number']][$row['seat_number']] = $row['player_id'];
                }
            }
            
            // Форматируем игроков для ответа
            $formattedPlayers = [];
            $maxNum = 0;
            foreach ($players as $p) {
                $formattedPlayers[] = [
                    'id' => $p['id'],
                    'num' => (int)$p['player_num'],
                    'nick' => $p['nickname'],
                    'status' => (int)$p['status'],
                    'reentries' => (int)$p['reentries'],
                    'addons' => (int)$p['addons'],
                    'bounties' => (int)$p['bounties'],
                    'manualPlace' => $p['manual_place']
                ];
                $maxNum = max($maxNum, (int)$p['player_num']);
            }
            
            echo json_encode([
                'success' => true,
                'meta' => [
                    'nextNumber' => $maxNum + 1,
                    'selectedPlayerId' => null
                ],
                'settings' => $settings,
                'players' => $formattedPlayers,
                'seating' => $seating
            ]);
            
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['error' => $e->getMessage()]);
        }
        break;
        
    case 'POST':
        // Создать новый турнир
        try {
            $input = json_decode(file_get_contents('php://input'), true);
            
            $settings = [
                'E' => $input['E'] ?? 100,
                'percentTopN' => $input['percentTopN'] ?? 18,
                'percents' => $input['percents'] ?? [25.0,13.1,9.5,7.5,6.3,5.5,4.8,4.3,3.9,2.6,2.5,2.4,2.3,2.2,2.1,2.1,2.0,1.9],
                'tables' => $input['tables'] ?? 6,
                'seats' => $input['seats'] ?? 10,
                'initialTables' => $input['initialTables'] ?? 6,
                'bountyValue' => $input['bountyValue'] ?? 50
            ];
            
            $stmt = $pdo->prepare("INSERT INTO admin_tournaments (name, settings) VALUES (?, ?)");
            $name = $input['name'] ?? 'Новый турнир';
            $stmt->execute([$name, json_encode($settings)]);
            
            $newId = $pdo->lastInsertId();
            
            // Создаем пустую рассадку
            $seatingStmt = $pdo->prepare("INSERT INTO admin_seating (tournament_id, table_number, seat_number) VALUES (?, ?, ?)");
            for ($t = 0; $t < $settings['tables']; $t++) {
                for ($s = 0; $s < $settings['seats']; $s++) {
                    $seatingStmt->execute([$newId, $t, $s]);
                }
            }
            
            echo json_encode(['success' => true, 'id' => $newId]);
            
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['error' => $e->getMessage()]);
        }
        break;
        
    case 'PUT':
        try {
            $input = json_decode(file_get_contents('php://input'), true);
            $action = $input['action'] ?? '';
            
            if ($action === 'update_settings') {
                // Обновление настроек
                $settings = [
                    'E' => $input['E'] ?? 100,
                    'percentTopN' => $input['percentTopN'] ?? 18,
                    'percents' => $input['percents'] ?? [],
                    'tables' => $input['tables'] ?? 6,
                    'seats' => $input['seats'] ?? 10,
                    'initialTables' => $input['initialTables'] ?? 6,
                    'bountyValue' => $input['bountyValue'] ?? 50
                ];
                
                $stmt = $pdo->prepare("UPDATE admin_tournaments SET settings = ? WHERE id = ?");
                $stmt->execute([json_encode($settings), $tournamentId]);
                
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'add_players') {
                // Добавление игроков
                $names = $input['names'] ?? [];
                $added = 0;
                
                // Получаем следующий номер
                $stmt = $pdo->prepare("SELECT MAX(player_num) as max_num FROM admin_players WHERE tournament_id = ?");
                $stmt->execute([$tournamentId]);
                $row = $stmt->fetch();
                $nextNum = ($row['max_num'] ?? 0) + 1;
                
                $insertStmt = $pdo->prepare("
                    INSERT INTO admin_players (tournament_id, player_num, nickname, status, reentries, addons, bounties)
                    VALUES (?, ?, ?, 0, ?, ?, 0)
                ");
                
                $reentries = (int)($input['reentries'] ?? 0);
                $addons = (int)($input['addons'] ?? 0);
                
                foreach ($names as $nick) {
                    if (!trim($nick)) continue;
                    try {
                        $insertStmt->execute([$tournamentId, $nextNum++, trim($nick), $reentries, $addons]);
                        $added++;
                    } catch (Exception $e) {
                        error_log("Player insert error: " . $e->getMessage());
                    }
                }
                
                echo json_encode(['success' => true, 'added' => $added]);
                
            } elseif ($action === 'update_player') {
                // Обновление игрока
                $playerId = $input['player_id'];
                $updates = [];
                $params = [];
                
                if (isset($input['status'])) {
                    $updates[] = "status = ?";
                    $params[] = (int)$input['status'];
                }
                if (isset($input['reentries'])) {
                    $updates[] = "reentries = ?";
                    $params[] = (int)$input['reentries'];
                }
                if (isset($input['addons'])) {
                    $updates[] = "addons = ?";
                    $params[] = (int)$input['addons'];
                }
                if (isset($input['bounties'])) {
                    $updates[] = "bounties = ?";
                    $params[] = (int)$input['bounties'];
                }
                if (array_key_exists('manual_place', $input)) {
                    $updates[] = "manual_place = ?";
                    $params[] = $input['manual_place'] !== null ? (int)$input['manual_place'] : null;
                }
                if (isset($input['nickname'])) {
                    $updates[] = "nickname = ?";
                    $params[] = trim($input['nickname']);
                }
                
                if (!empty($updates)) {
                    $params[] = $playerId;
                    $params[] = $tournamentId;
                    $sql = "UPDATE admin_players SET " . implode(", ", $updates) . " WHERE id = ? AND tournament_id = ?";
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute($params);
                }
                
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'seat_player') {
                // Посадка игрока
                $playerId = $input['player_id'];
                $tableNum = (int)$input['table'];
                $seatNum = (int)$input['seat'];
                
                // Удаляем игрока с предыдущего места
                $stmt = $pdo->prepare("UPDATE admin_seating SET player_id = NULL WHERE tournament_id = ? AND player_id = ?");
                $stmt->execute([$tournamentId, $playerId]);
                
                // Сажаем на новое место
                $stmt = $pdo->prepare("
                    INSERT INTO admin_seating (tournament_id, table_number, seat_number, player_id)
                    VALUES (?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE player_id = VALUES(player_id)
                ");
                $stmt->execute([$tournamentId, $tableNum, $seatNum, $playerId]);
                
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'unseat_player') {
                // Снять игрока с места
                $playerId = $input['player_id'];
                
                $stmt = $pdo->prepare("UPDATE admin_seating SET player_id = NULL WHERE tournament_id = ? AND player_id = ?");
                $stmt->execute([$tournamentId, $playerId]);
                
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'delete_player') {
                // Удалить игрока
                $playerId = $input['player_id'];
                
                // Сначала удаляем из рассадки
                $stmt = $pdo->prepare("UPDATE admin_seating SET player_id = NULL WHERE tournament_id = ? AND player_id = ?");
                $stmt->execute([$tournamentId, $playerId]);
                
                // Потом удаляем игрока
                $stmt = $pdo->prepare("DELETE FROM admin_players WHERE id = ? AND tournament_id = ?");
                $stmt->execute([$playerId, $tournamentId]);
                
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'clear_seating') {
                // Очистить всю рассадку
                $stmt = $pdo->prepare("UPDATE admin_seating SET player_id = NULL WHERE tournament_id = ?");
                $stmt->execute([$tournamentId]);
                echo json_encode(['success' => true]);
                
            } elseif ($action === 'reset_all') {
                // Полный сброс турнира
                $pdo->beginTransaction();
                try {
                    // Удаляем всех игроков
                    $stmt = $pdo->prepare("DELETE FROM admin_players WHERE tournament_id = ?");
                    $stmt->execute([$tournamentId]);
                    
                    // Очищаем рассадку
                    $stmt = $pdo->prepare("UPDATE admin_seating SET player_id = NULL WHERE tournament_id = ?");
                    $stmt->execute([$tournamentId]);
                    
                    // Сбрасываем настройки на дефолтные
                    $defaultSettings = [
                        'E' => 100,
                        'percentTopN' => 18,
                        'percents' => [25.0,13.1,9.5,7.5,6.3,5.5,4.8,4.3,3.9,2.6,2.5,2.4,2.3,2.2,2.1,2.1,2.0,1.9],
                        'tables' => 6,
                        'seats' => 10,
                        'initialTables' => 6,
                        'bountyValue' => 50
                    ];
                    $stmt = $pdo->prepare("UPDATE admin_tournaments SET settings = ? WHERE id = ?");
                    $stmt->execute([json_encode($defaultSettings), $tournamentId]);
                    
                    $pdo->commit();
                    echo json_encode(['success' => true]);
                } catch (Exception $e) {
                    $pdo->rollBack();
                    throw $e;
                }
                
            } elseif ($action === 'save_state') {
                // Полное сохранение состояния
                $state = $input['state'] ?? null;
                if ($state && isset($state['settings'])) {
                    $stmt = $pdo->prepare("UPDATE admin_tournaments SET settings = ? WHERE id = ?");
                    $stmt->execute([json_encode($state['settings']), $tournamentId]);
                }
                echo json_encode(['success' => true]);
                
            } else {
                echo json_encode(['success' => true]);
            }
            
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['error' => $e->getMessage()]);
        }
        break;
        
    default:
        http_response_code(405);
        echo json_encode(['error' => 'Method not allowed']);
}