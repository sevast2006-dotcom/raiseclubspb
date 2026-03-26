<?php
require_once 'config.php';

header('Content-Type: application/json; charset=utf-8');

$pdo = getDB();

$raw = file_get_contents('php://input');
$data = json_decode($raw, true);

$telegramId = isset($data['telegram_id']) ? (int)$data['telegram_id'] : 0;
if ($telegramId <= 0) {
  http_response_code(400);
  echo json_encode(['error' => 'telegram_id required']);
  exit;
}

$token = defined('TG_BOT_TOKEN') ? TG_BOT_TOKEN : '';
if (!$token) {
  http_response_code(500);
  echo json_encode(['error' => 'TG_BOT_TOKEN not set']);
  exit;
}

function tg_api($method, $params, $token) {
  $url = "https://api.telegram.org/bot{$token}/{$method}";
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query($params),
    CURLOPT_TIMEOUT => 10,
  ]);
  $resp = curl_exec($ch);
  $err = curl_error($ch);
  curl_close($ch);

  if ($resp === false) throw new Exception($err ?: 'curl failed');
  $json = json_decode($resp, true);
  if (!$json || empty($json['ok'])) throw new Exception('TG API error: ' . $resp);
  return $json['result'];
}

try {
  $photos = tg_api('getUserProfilePhotos', ['user_id' => $telegramId, 'limit' => 1], $token);
  if (empty($photos['total_count'])) {
    echo json_encode(['photo_url' => null]);
    exit;
  }

  // берём самое большое фото из первого набора
  $sizes = $photos['photos'][0];
  $big = end($sizes);
  $fileId = $big['file_id'];

  $file = tg_api('getFile', ['file_id' => $fileId], $token);
  $filePath = $file['file_path'];

  $photoUrl = "https://api.telegram.org/file/bot{$token}/{$filePath}";

  // сохраняем в players.photo_url
  $stmt = $pdo->prepare("UPDATE players SET photo_url = ? WHERE telegram_id = ?");
  $stmt->execute([$photoUrl, $telegramId]);

  echo json_encode(['photo_url' => $photoUrl]);
} catch (Exception $e) {
  http_response_code(500);
  echo json_encode(['error' => $e->getMessage()]);
}
