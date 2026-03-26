<?php
error_reporting(E_ALL);
ini_set('display_errors', 1);

require_once 'config.php';

session_name(APP_SESSION_COOKIE);
session_start();

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed'], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $pdo = getDB();
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'DB error: ' . $e->getMessage()], JSON_UNESCAPED_UNICODE);
    exit;
}

$playerId = isset($_SESSION['player_id']) ? (int) $_SESSION['player_id'] : 0;

if ($playerId <= 0) {
    http_response_code(401);
    echo json_encode(['error' => 'Не авторизован'], JSON_UNESCAPED_UNICODE);
    exit;
}

$raw = file_get_contents('php://input');
$data = json_decode($raw, true);
$data = is_array($data) ? $data : [];

$nickname = trim((string) ($data['nickname'] ?? ''));

if ($nickname === '') {
    http_response_code(400);
    echo json_encode(['error' => 'Введите ник'], JSON_UNESCAPED_UNICODE);
    exit;
}

if (mb_strlen($nickname) < 3) {
    http_response_code(400);
    echo json_encode(['error' => 'Ник должен быть минимум 3 символа'], JSON_UNESCAPED_UNICODE);
    exit;
}

if (mb_strlen($nickname) > 24) {
    http_response_code(400);
    echo json_encode(['error' => 'Ник должен быть не длиннее 24 символов'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Можно оставить только буквы, цифры, пробел, _, -, если хочешь мягкую валидацию
if (!preg_match('/^[\p{L}\p{N}_\-\s]+$/u', $nickname)) {
    http_response_code(400);
    echo json_encode(['error' => 'Ник содержит недопустимые символы'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Проверка уникальности ника
$stmt = $pdo->prepare('SELECT id FROM players WHERE nickname = ? AND id <> ? LIMIT 1');
$stmt->execute([$nickname, $playerId]);

if ($stmt->fetch()) {
    http_response_code(409);
    echo json_encode(['error' => 'Этот ник уже занят'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Проверим, есть ли колонка onboarding_completed
$hasOnboardingCompleted = false;
try {
    $check = $pdo->query("SHOW COLUMNS FROM players LIKE 'onboarding_completed'");
    $hasOnboardingCompleted = (bool) $check->fetch();
} catch (Throwable $e) {
    $hasOnboardingCompleted = false;
}

try {
    if ($hasOnboardingCompleted) {
        $stmt = $pdo->prepare("
            UPDATE players
            SET
                nickname = ?,
                name = ?,
                onboarding_completed = 1
            WHERE id = ?
        ");
        $stmt->execute([$nickname, $nickname, $playerId]);
    } else {
        $stmt = $pdo->prepare("
            UPDATE players
            SET
                nickname = ?,
                name = ?
            WHERE id = ?
        ");
        $stmt->execute([$nickname, $nickname, $playerId]);
    }

    $stmt = $pdo->prepare('SELECT * FROM players WHERE id = ? LIMIT 1');
    $stmt->execute([$playerId]);
    $player = $stmt->fetch(PDO::FETCH_ASSOC);

    echo json_encode([
        'success' => true,
        'player' => $player
    ], JSON_UNESCAPED_UNICODE);
    exit;
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Не удалось завершить onboarding: ' . $e->getMessage()], JSON_UNESCAPED_UNICODE);
    exit;
}