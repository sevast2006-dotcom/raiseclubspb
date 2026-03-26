<?php
error_reporting(E_ALL);
ini_set('display_errors', 1);

require_once 'config.php';

session_name(APP_SESSION_COOKIE);
session_start();

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

try {
    $pdo = getDB();
    ensurePlayersEmailColumns($pdo);
} catch (Throwable $e) {
    appJsonResponse(['error' => 'DB error: ' . $e->getMessage()], 500);
}

function emailAuthError(string $message, int $status = 400): void
{
    appJsonResponse(['error' => $message], $status);
}

function getJsonInput(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) {
        return [];
    }

    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function currentPlayer(PDO $pdo): ?array
{
    $playerId = isset($_SESSION['player_id']) ? (int)$_SESSION['player_id'] : 0;

    if ($playerId <= 0) {
        return null;
    }

    $stmt = $pdo->prepare('SELECT * FROM players WHERE id = ? LIMIT 1');
    $stmt->execute([$playerId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    return $row ?: null;
}

function canSendCodeAgain(?string $lastSentAt): bool
{
    if (!$lastSentAt) {
        return true;
    }

    return (time() - strtotime($lastSentAt)) >= 60;
}

function playerByEmail(PDO $pdo, string $email): ?array
{
    $stmt = $pdo->prepare('SELECT * FROM players WHERE email = ? LIMIT 1');
    $stmt->execute([$email]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    return $row ?: null;
}

function playerById(PDO $pdo, int $id): ?array
{
    $stmt = $pdo->prepare('SELECT * FROM players WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);

    return $row ?: null;
}

function makeBaseNickname(string $email): string
{
    $localPart = strtok($email, '@');
    $localPart = $localPart !== false ? $localPart : 'player';

    $localPart = preg_replace('/[^a-zA-Z0-9_]+/', '', $localPart);
    $localPart = trim((string)$localPart);

    if ($localPart === '') {
        $localPart = 'player';
    }

    return mb_substr($localPart, 0, 18);
}

function makeUniqueNickname(PDO $pdo, string $email): string
{
    $base = makeBaseNickname($email);
    $candidate = $base;

    for ($i = 0; $i < 25; $i++) {
        $stmt = $pdo->prepare('SELECT id FROM players WHERE nickname = ? LIMIT 1');
        $stmt->execute([$candidate]);

        if (!$stmt->fetch()) {
            return $candidate;
        }

        $suffix = (string)random_int(100, 999);
        $candidate = mb_substr($base, 0, max(3, 21 - strlen($suffix))) . $suffix;
    }

    return 'player' . random_int(10000, 99999);
}

function createSitePlayer(PDO $pdo, string $email): array
{
    $nickname = makeUniqueNickname($pdo, $email);
    $name = $nickname;

    $sql = "
        INSERT INTO players (
            telegram_id,
            telegram_username,
            username,
            name,
            nickname,
            email,
            fixed_number,
            photo_url,
            points,
            bounty,
            ko,
            tournaments_played,
            nickname_changed
        ) VALUES (
            NULL,
            NULL,
            NULL,
            ?,
            ?,
            ?,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0
        )
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        $name,
        $nickname,
        $email
    ]);

    return playerById($pdo, (int)$pdo->lastInsertId());
}

function mergeTelegramIntoTarget(PDO $pdo, array $telegramPlayer, array $targetPlayer): array
{
    if (empty($telegramPlayer['telegram_id'])) {
        return $targetPlayer;
    }

    if (
        !empty($targetPlayer['telegram_id']) &&
        (string)$targetPlayer['telegram_id'] !== (string)$telegramPlayer['telegram_id']
    ) {
        emailAuthError('Эта почта уже привязана к другому Telegram-аккаунту', 409);
    }

    $pdo->beginTransaction();

    try {
        $hasUsername = columnExists($pdo, 'players', 'username');

        if ($hasUsername) {
            $sql = "
                UPDATE players
                SET
                    telegram_id = ?,
                    username = COALESCE(NULLIF(username, ''), ?),
                    telegram_username = COALESCE(NULLIF(telegram_username, ''), ?),
                    email = ?,
                    email_verified_at = NOW(),
                    email_bind_code_hash = NULL,
                    email_bind_code_expires_at = NULL,
                    email_login_code_hash = NULL,
                    email_login_code_expires_at = NULL,
                    email_bind_target_player_id = NULL
                WHERE id = ?
            ";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([
                $telegramPlayer['telegram_id'],
                $telegramPlayer['username'] ?? null,
                $telegramPlayer['telegram_username'] ?? null,
                $targetPlayer['email'],
                (int)$targetPlayer['id']
            ]);
        } else {
            $sql = "
                UPDATE players
                SET
                    telegram_id = ?,
                    telegram_username = COALESCE(NULLIF(telegram_username, ''), ?),
                    email = ?,
                    email_verified_at = NOW(),
                    email_bind_code_hash = NULL,
                    email_bind_code_expires_at = NULL,
                    email_login_code_hash = NULL,
                    email_login_code_expires_at = NULL,
                    email_bind_target_player_id = NULL
                WHERE id = ?
            ";
            $stmt = $pdo->prepare($sql);
            $stmt->execute([
                $telegramPlayer['telegram_id'],
                $telegramPlayer['telegram_username'] ?? null,
                $targetPlayer['email'],
                (int)$targetPlayer['id']
            ]);
        }

        $cleanup = $pdo->prepare("
            UPDATE players
            SET
                telegram_id = NULL,
                telegram_username = NULL,
                email = NULL,
                email_verified_at = NULL,
                email_bind_code_hash = NULL,
                email_bind_code_expires_at = NULL,
                email_bind_target_player_id = NULL
            WHERE id = ?
        ");
        $cleanup->execute([(int)$telegramPlayer['id']]);

        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return playerById($pdo, (int)$targetPlayer['id']);
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$input = getJsonInput();

if ($method === 'GET' && $action === 'session') {
    $player = currentPlayer($pdo);

    appJsonResponse([
        'authenticated' => (bool)$player,
        'player' => $player
    ]);
}

if ($method === 'POST' && $action === 'send_bind_code') {
    $playerId = isset($input['player_id']) ? (int)$input['player_id'] : 0;
    $email = normalizeEmail((string)($input['email'] ?? ''));

    if ($playerId <= 0) {
        emailAuthError('player_id обязателен');
    }

    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        emailAuthError('Некорректный email');
    }

    $player = playerById($pdo, $playerId);

    if (!$player) {
        emailAuthError('Игрок не найден', 404);
    }

    if (empty($player['telegram_id'])) {
        emailAuthError('Привязка email разрешена только для Telegram-аккаунта');
    }

    if (!canSendCodeAgain($player['email_code_sent_at'] ?? null)) {
        emailAuthError('Новый код можно запросить через минуту', 429);
    }

    $target = playerByEmail($pdo, $email);

    if (
        $target &&
        (int)$target['id'] !== $playerId &&
        !empty($target['telegram_id']) &&
        (string)$target['telegram_id'] !== (string)$player['telegram_id']
    ) {
        emailAuthError('Эта почта уже привязана к другому Telegram-аккаунту', 409);
    }

    $code = generateEmailCode();
    $hash = password_hash($code, PASSWORD_DEFAULT);
    $expiresAt = date('Y-m-d H:i:s', time() + EMAIL_CODE_TTL_MINUTES * 60);

    if ($target && (int)$target['id'] !== $playerId) {
        $upd = $pdo->prepare("
            UPDATE players
            SET
                email_bind_code_hash = ?,
                email_bind_code_expires_at = ?,
                email_code_sent_at = NOW(),
                email_bind_target_player_id = ?
            WHERE id = ?
        ");
        $upd->execute([
            $hash,
            $expiresAt,
            (int)$target['id'],
            $playerId
        ]);
    } else {
        $upd = $pdo->prepare("
            UPDATE players
            SET
                email = ?,
                email_bind_code_hash = ?,
                email_bind_code_expires_at = ?,
                email_code_sent_at = NOW(),
                email_bind_target_player_id = NULL
            WHERE id = ?
        ");
        $upd->execute([
            $email,
            $hash,
            $expiresAt,
            $playerId
        ]);
    }

    if (!sendAuthCodeEmail($email, $code, 'bind')) {
        emailAuthError('Не удалось отправить письмо. Проверь настройку почты на сервере.', 500);
    }

    appJsonResponse([
        'success' => true,
        'message' => 'Код отправлен'
    ]);
}

if ($method === 'POST' && $action === 'verify_bind_code') {
    $playerId = isset($input['player_id']) ? (int)$input['player_id'] : 0;
    $code = trim((string)($input['code'] ?? ''));

    if ($playerId <= 0) {
        emailAuthError('player_id обязателен');
    }

    if ($code === '') {
        emailAuthError('Введите код');
    }

    $player = playerById($pdo, $playerId);

    if (!$player) {
        emailAuthError('Игрок не найден', 404);
    }

    if (empty($player['email_bind_code_hash']) || empty($player['email_bind_code_expires_at'])) {
        emailAuthError('Сначала запросите код');
    }

    if (strtotime($player['email_bind_code_expires_at']) < time()) {
        emailAuthError('Код истёк', 410);
    }

    if (!password_verify($code, $player['email_bind_code_hash'])) {
        emailAuthError('Неверный код', 401);
    }

    $targetId = isset($player['email_bind_target_player_id'])
        ? (int)$player['email_bind_target_player_id']
        : 0;

    // Если нашли существующий сайт-профиль с этой почтой — склеиваем аккаунты
    if ($targetId > 0 && $targetId !== $playerId) {
        $target = playerById($pdo, $targetId);

        if (!$target) {
            emailAuthError('Целевой профиль не найден', 404);
        }

        $merged = mergeTelegramIntoTarget($pdo, $player, $target);
        $_SESSION['player_id'] = (int)$merged['id'];

        appJsonResponse([
            'success' => true,
            'merged' => true,
            'player' => $merged,
            'needs_onboarding' => empty($merged['onboarding_completed'])
        ]);
    }

    // Иначе это новая почта для текущего Telegram-профиля
    if (empty($player['email'])) {
        emailAuthError('Не найден email для подтверждения', 400);
    }

    $upd = $pdo->prepare("
        UPDATE players
        SET
            email_verified_at = NOW(),
            email_bind_code_hash = NULL,
            email_bind_code_expires_at = NULL,
            email_bind_target_player_id = NULL
        WHERE id = ?
    ");
    $upd->execute([$playerId]);

    $_SESSION['player_id'] = $playerId;
    $fresh = playerById($pdo, $playerId);

    appJsonResponse([
        'success' => true,
        'player' => $fresh,
        'needs_onboarding' => empty($fresh['onboarding_completed'])
    ]);
}

if ($method === 'POST' && $action === 'send_login_code') {
    $email = normalizeEmail((string)($input['email'] ?? ''));

    @file_put_contents(
        __DIR__ . '/email_debug.log',
        date('Y-m-d H:i:s') . " | START send_login_code | email={$email}" . PHP_EOL,
        FILE_APPEND
    );

    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        emailAuthError('Некорректный email');
    }

    $player = playerByEmail($pdo, $email);

    @file_put_contents(
        __DIR__ . '/email_debug.log',
        date('Y-m-d H:i:s') . ' | playerByEmail=' . json_encode($player, JSON_UNESCAPED_UNICODE) . PHP_EOL,
        FILE_APPEND
    );

    if (!$player) {
        try {
            $player = createSitePlayer($pdo, $email);

            @file_put_contents(
                __DIR__ . '/email_debug.log',
                date('Y-m-d H:i:s') . ' | created player=' . json_encode($player, JSON_UNESCAPED_UNICODE) . PHP_EOL,
                FILE_APPEND
            );
        } catch (Throwable $e) {
            @file_put_contents(
                __DIR__ . '/email_debug.log',
                date('Y-m-d H:i:s') . ' | CREATE ERROR: ' . $e->getMessage() . PHP_EOL,
                FILE_APPEND
            );

            emailAuthError('Ошибка создания нового профиля: ' . $e->getMessage(), 500);
        }
    }

    if (!$player || empty($player['id'])) {
        emailAuthError('Не удалось создать или найти профиль', 500);
    }

    if (!canSendCodeAgain($player['email_code_sent_at'] ?? null)) {
        emailAuthError('Новый код можно запросить через минуту', 429);
    }

    $code = generateEmailCode();
    $hash = password_hash($code, PASSWORD_DEFAULT);
    $expiresAt = date('Y-m-d H:i:s', time() + EMAIL_CODE_TTL_MINUTES * 60);

    $upd = $pdo->prepare("
        UPDATE players
        SET
            email = ?,
            email_login_code_hash = ?,
            email_login_code_expires_at = ?,
            email_code_sent_at = NOW()
        WHERE id = ?
    ");
    $upd->execute([
        $email,
        $hash,
        $expiresAt,
        (int)$player['id']
    ]);

    if (!sendAuthCodeEmail($email, $code, 'login')) {
        emailAuthError('Не удалось отправить письмо. Проверь настройку почты на сервере.', 500);
    }

    appJsonResponse([
        'success' => true,
        'message' => 'Код отправлен'
    ]);
}

if ($method === 'POST' && $action === 'verify_login_code') {
    $email = normalizeEmail((string)($input['email'] ?? ''));
    $code = trim((string)($input['code'] ?? ''));

    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        emailAuthError('Некорректный email');
    }

    if ($code === '') {
        emailAuthError('Введите код');
    }

    $player = playerByEmail($pdo, $email);

    if (!$player) {
        emailAuthError('Аккаунт не найден', 404);
    }

    if (empty($player['email_login_code_hash']) || empty($player['email_login_code_expires_at'])) {
        emailAuthError('Сначала запросите код');
    }

    if (strtotime($player['email_login_code_expires_at']) < time()) {
        emailAuthError('Код истёк', 410);
    }

    if (!password_verify($code, $player['email_login_code_hash'])) {
        emailAuthError('Неверный код', 401);
    }

    $upd = $pdo->prepare("
        UPDATE players
        SET
            email = ?,
            email_verified_at = COALESCE(email_verified_at, NOW()),
            email_login_code_hash = NULL,
            email_login_code_expires_at = NULL
        WHERE id = ?
    ");
    $upd->execute([
        $email,
        (int)$player['id']
    ]);

    $_SESSION['player_id'] = (int)$player['id'];
    $fresh = playerById($pdo, (int)$player['id']);

    appJsonResponse([
        'success' => true,
        'player' => $fresh,
        'needs_onboarding' => empty($fresh['onboarding_completed'])
    ]);
}

if ($method === 'POST' && $action === 'logout') {
    $_SESSION = [];

    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();

        setcookie(
            session_name(),
            '',
            time() - 42000,
            $params['path'],
            $params['domain'],
            $params['secure'],
            $params['httponly']
        );
    }

    session_destroy();

    appJsonResponse(['success' => true]);
}

emailAuthError('Маршрут не найден', 404);