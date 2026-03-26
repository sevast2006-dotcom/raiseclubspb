<?php
session_start();
require_once 'config.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getDB();
$input = file_get_contents('php://input');
$data = json_decode($input, true);

$email = trim($data['email'] ?? '');
$code = trim($data['code'] ?? '');
$nickname = trim($data['nickname'] ?? '');
$action = $data['action'] ?? 'verify';

if (!$email || !$code) {
    http_response_code(400);
    echo json_encode(['error' => 'Email и код обязательны']);
    exit;
}

try {
    // Проверяем код
    $stmt = $pdo->prepare("
        SELECT * FROM auth_codes 
        WHERE email = ? AND code = ? AND used = FALSE AND expires_at > NOW()
        ORDER BY id DESC LIMIT 1
    ");
    $stmt->execute([$email, $code]);
    $auth = $stmt->fetch();

    if (!$auth) {
        http_response_code(401);
        echo json_encode(['error' => 'Неверный или просроченный код']);
        exit;
    }

    if ($action === 'complete') {
        // Проверяем, есть ли игрок с таким email
        $stmt = $pdo->prepare("SELECT * FROM players WHERE email = ?");
        $stmt->execute([$email]);
        $existingPlayer = $stmt->fetch();

        if ($existingPlayer) {
            // Если нет ника — обновляем
            if (empty($existingPlayer['nickname']) && $nickname) {
                $stmt = $pdo->prepare("UPDATE players SET nickname = ?, name = ? WHERE id = ?");
                $stmt->execute([$nickname, $nickname, $existingPlayer['id']]);
                $existingPlayer['nickname'] = $nickname;
            } elseif ($existingPlayer['nickname'] !== $nickname) {
                http_response_code(409);
                echo json_encode(['error' => 'Этот email уже привязан к нику: ' . $existingPlayer['nickname']]);
                exit;
            }
            
            $stmt = $pdo->prepare("UPDATE auth_codes SET used = TRUE WHERE id = ?");
            $stmt->execute([$auth['id']]);
            
            $_SESSION['web_user_id'] = $existingPlayer['id'];
            echo json_encode(['success' => true, 'player' => $existingPlayer]);
            exit;
        }

        // Новый игрок
        if (!$nickname) {
            http_response_code(422);
            echo json_encode(['error' => 'nickname_required']);
            exit;
        }

        // Проверяем ник
        $stmt = $pdo->prepare("SELECT id FROM players WHERE nickname = ?");
        $stmt->execute([$nickname]);
        if ($stmt->fetch()) {
            http_response_code(409);
            echo json_encode(['error' => 'Ник уже занят, выберите другой']);
            exit;
        }

        // Создаем игрока
        $stmt = $pdo->prepare("
            INSERT INTO players (email, nickname, name, points, bounty, tournaments_played) 
            VALUES (?, ?, ?, 0, 0, 0)
        ");
        $stmt->execute([$email, $nickname, $nickname]);
        $newPlayerId = $pdo->lastInsertId();

        $stmt = $pdo->prepare("UPDATE auth_codes SET used = TRUE WHERE id = ?");
        $stmt->execute([$auth['id']]);

        $_SESSION['web_user_id'] = $newPlayerId;

        $stmt = $pdo->prepare("SELECT * FROM players WHERE id = ?");
        $stmt->execute([$newPlayerId]);
        $player = $stmt->fetch();

        echo json_encode(['success' => true, 'player' => $player]);
        exit;
    }

    echo json_encode(['success' => true, 'valid' => true]);
    
} catch (Exception $e) {
    error_log("Verify code error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(['error' => 'Ошибка сервера']);
}