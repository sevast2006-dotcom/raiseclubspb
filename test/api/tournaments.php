<?php
require_once 'config.php';

session_start();

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'OPTIONS') { http_response_code(200); exit; }
if ($method !== 'GET' && empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$pdo = getDB();

switch ($method) {
    case 'GET':
        // Получить все турниры или один по ID
        if (isset($_GET['id'])) {
            $stmt = $pdo->prepare("SELECT * FROM tournaments WHERE id = ?");
            $stmt->execute([$_GET['id']]);
            $tournament = $stmt->fetch();
            
            // Получаем количество регистраций
            if ($tournament) {
                $stmt = $pdo->prepare("SELECT COUNT(*) as count FROM registrations WHERE tournament_id = ? AND status != 'waiting'");
                $stmt->execute([$_GET['id']]);
                $tournament['registeredCount'] = $stmt->fetch()['count'];
            }
            
            echo json_encode($tournament);
        } else {
            $stmt = $pdo->query("SELECT * FROM tournaments ORDER BY date DESC");
            $tournaments = $stmt->fetchAll();
            
            // Добавляем количество регистраций для каждого турнира
            foreach ($tournaments as &$tournament) {
                $stmt = $pdo->prepare("SELECT COUNT(*) as count FROM registrations WHERE tournament_id = ? AND status != 'waiting'");
                $stmt->execute([$tournament['id']]);
                $tournament['registeredCount'] = $stmt->fetch()['count'];
            }
            
            echo json_encode($tournaments);
        }
        break;

    case 'POST':
        $data = json_decode(file_get_contents('php://input'), true);
        
        if (!isset($data['title']) || !isset($data['date'])) {
            http_response_code(400);
            echo json_encode(['error' => 'title and date are required']);
            return;
        }

        $stmt = $pdo->prepare("INSERT INTO tournaments (title, series, date, time, seats, max_players, rules, description, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $data['title'],
            $data['series'] ?? 'Основной',
            $data['date'],
            $data['time'] ?? null,
            $data['seats'] ?? 0,
            $data['max_players'] ?? 0,
            $data['rules'] ?? null,
            $data['description'] ?? null,
            $data['status'] ?? 'upcoming'
        ]);
        
        echo json_encode(['id' => $pdo->lastInsertId()]);
        break;

    case 'PUT':
        $data = json_decode(file_get_contents('php://input'), true);
        
        if (!isset($data['id'])) {
            http_response_code(400);
            echo json_encode(['error' => 'id required']);
            return;
        }

        $stmt = $pdo->prepare("UPDATE tournaments SET title = ?, series = ?, date = ?, time = ?, seats = ?, max_players = ?, rules = ?, description = ?, status = ? WHERE id = ?");
        $stmt->execute([
            $data['title'] ?? '',
            $data['series'] ?? 'Основной',
            $data['date'] ?? null,
            $data['time'] ?? null,
            $data['seats'] ?? 0,
            $data['max_players'] ?? 0,
            $data['rules'] ?? null,
            $data['description'] ?? null,
            $data['status'] ?? 'upcoming',
            $data['id']
        ]);
        
        echo json_encode(['success' => true]);
        break;

    case 'DELETE':
        if (!isset($_GET['id'])) {
            http_response_code(400);
            echo json_encode(['error' => 'id required']);
            return;
        }

        $id = (int)$_GET['id'];

        try {
            $pdo->beginTransaction();

            // Удаляем связанные рассадки/сессии/регистрации, чтобы не упираться в внешние ключи
            // tournament_seating -> tournament_sessions -> registrations -> tournaments
            $stmt = $pdo->prepare("DELETE FROM tournament_seating WHERE session_id IN (SELECT id FROM tournament_sessions WHERE tournament_id = ?)");
            $stmt->execute([$id]);

            $stmt = $pdo->prepare("DELETE FROM tournament_sessions WHERE tournament_id = ?");
            $stmt->execute([$id]);

            $stmt = $pdo->prepare("DELETE FROM registrations WHERE tournament_id = ?");
            $stmt->execute([$id]);

            $stmt = $pdo->prepare("DELETE FROM tournaments WHERE id = ?");
            $stmt->execute([$id]);

            $pdo->commit();
            echo json_encode(['success' => true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            http_response_code(500);
            echo json_encode(['error' => 'Delete failed', 'details' => $e->getMessage()]);
        }
        break;

    default:
        http_response_code(405);
        echo json_encode(['error' => 'Method not allowed']);
        break;
}
