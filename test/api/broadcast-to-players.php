<?php
require_once 'config.php';
session_start();

if (empty($_SESSION['is_admin'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$token = TG_BOT_TOKEN;
$pdo = getDB();

$input = json_decode(file_get_contents('php://input'), true);
$message = $input['message'] ?? '';
$filter = $input['filter'] ?? 'all'; // all, with_telegram, without_telegram
$imageUrl = $input['image_url'] ?? null;

if (empty($message)) {
    http_response_code(400);
    echo json_encode(['error' => 'Message required']);
    exit;
}

// Ручная отправка конкретному ID
if (isset($_GET['manual'])) {
    $telegramId = $input['telegram_id'] ?? null;
    $imageUrl = $input['image_url'] ?? null;
    
    if (!$telegramId) {
        echo json_encode(['success' => false, 'error' => 'Telegram ID required']);
        exit;
    }
    
    $personalMessage = "<b>RAISE CLUB</b>\n\n" . $message;
    
    $keyboard = [
        'inline_keyboard' => [
            [
                ['text' => '🚀 Открыть приложение', 'web_app' => ['url' => 'https://raiseclubspb.ru/index.html']]
            ]
        ]
    ];
    
    $result = sendTelegramMessage($telegramId, $personalMessage, $imageUrl, $keyboard);
    
    if ($result) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'error' => 'Failed to send message']);
    }
    exit;
}

// Тестовый режим - отправляем админу
if (isset($_GET['test'])) {
    // ВАШ TELEGRAM ID
    $adminId = 6540040084;
    $testImageUrl = $input['image_url'] ?? null;
    
    $result = sendTelegramMessage($adminId, "🔔 ТЕСТ РАССЫЛКИ\n\n" . $message, $testImageUrl);
    
    if ($result) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'error' => 'Failed to send test message']);
    }
    exit;
}

// Получаем игроков для рассылки
$sql = "SELECT id, telegram_id, COALESCE(telegram_username, '') as username, nickname, name FROM players WHERE 1=1";
$params = [];

if ($filter === 'with_telegram') {
    $sql .= " AND telegram_id IS NOT NULL AND telegram_id != 0";
} elseif ($filter === 'without_telegram') {
    $sql .= " AND (telegram_id IS NULL OR telegram_id = 0)";
}

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$players = $stmt->fetchAll();

// Для потоковой отправки
header('Content-Type: text/event-stream');
header('Cache-Control: no-cache');
header('Connection: keep-alive');

$total = count($players);
$sent = 0;
$failed = 0;
$noTelegram = 0;

echo "data: " . json_encode(['type' => 'start', 'total' => $total]) . "\n\n";
ob_flush();
flush();

foreach ($players as $player) {
    // Пропускаем игроков без telegram_id
    if (empty($player['telegram_id'])) {
        $noTelegram++;
        echo "data: " . json_encode([
            'type' => 'skip',
            'player' => $player['nickname'] ?: $player['name'] ?: "#{$player['id']}",
            'reason' => 'no telegram_id'
        ]) . "\n\n";
        ob_flush();
        flush();
        continue;
    }
    
    // Формируем персональное сообщение
    $personalMessage = "<b>RAISE CLUB</b>\n\n";
    
    if ($player['nickname']) {
        $personalMessage .= "Привет, <b>{$player['nickname']}</b>!\n\n";
    }
    
    $personalMessage .= $message;
    
    // Добавляем кнопку для открытия приложения
    $keyboard = [
        'inline_keyboard' => [
            [
                ['text' => '🚀 Открыть приложение', 'web_app' => ['url' => 'https://raiseclubspb.ru/index.html']]
            ]
        ]
    ];
    
    $result = sendTelegramMessage($player['telegram_id'], $personalMessage, $imageUrl, $keyboard);
    
    if ($result) {
        $sent++;
        echo "data: " . json_encode([
            'type' => 'success',
            'player' => $player['nickname'] ?: $player['name'] ?: "#{$player['id']}"
        ]) . "\n\n";
    } else {
        $failed++;
        echo "data: " . json_encode([
            'type' => 'fail',
            'player' => $player['nickname'] ?: $player['name'] ?: "#{$player['id']}"
        ]) . "\n\n";
    }
    
    echo "data: " . json_encode([
        'type' => 'progress',
        'sent' => $sent,
        'total' => $total,
        'failed' => $failed,
        'no_telegram' => $noTelegram
    ]) . "\n\n";
    ob_flush();
    flush();
    
    // Небольшая задержка
    usleep(200000); // 0.2 секунды
}

echo "data: " . json_encode([
    'type' => 'complete',
    'sent' => $sent,
    'failed' => $failed,
    'no_telegram' => $noTelegram,
    'total' => $total
]) . "\n\n";
ob_flush();
flush();

function sendTelegramMessage($chatId, $text, $imageUrl = null, $keyboard = null) {
    $token = TG_BOT_TOKEN;
    
    if ($imageUrl) {
        // Отправляем картинку с подписью
        $url = "https://api.telegram.org/bot{$token}/sendPhoto";
        $data = [
            'chat_id' => $chatId,
            'photo' => $imageUrl,
            'caption' => $text,
            'parse_mode' => 'HTML'
        ];
    } else {
        // Отправляем только текст
        $url = "https://api.telegram.org/bot{$token}/sendMessage";
        $data = [
            'chat_id' => $chatId,
            'text' => $text,
            'parse_mode' => 'HTML'
        ];
    }
    
    if ($keyboard) {
        $data['reply_markup'] = json_encode($keyboard);
    }
    
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_POST, 1);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $data);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    
    $result = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    
    if ($result === false || $httpCode != 200) {
        error_log("Failed to send to chat $chatId: HTTP $httpCode");
        return false;
    }
    
    return true;
}