<?php
require_once 'config.php';

session_start();

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'OPTIONS') { http_response_code(200); exit; }

$pdo = getDB();

switch ($method) {
  case 'GET':
    if (isset($_GET['player_id'])) {
      $stmt = $pdo->prepare("SELECT accepted FROM user_consent WHERE player_id = ?");
      $stmt->execute([$_GET['player_id']]);
      $result = $stmt->fetch();
      echo json_encode(['accepted' => $result ? (bool)$result['accepted'] : false]);
      exit;
    }
    echo json_encode(['accepted' => false]);
    exit;

  case 'POST':
    $data = json_decode(file_get_contents('php://input'), true);

    if (!isset($data['player_id'])) {
      http_response_code(400);
      echo json_encode(['error' => 'player_id required']);
      exit;
    }

    $stmt = $pdo->prepare("INSERT INTO user_consent (player_id, accepted) VALUES (?, 1)
                           ON DUPLICATE KEY UPDATE accepted = 1");
    $stmt->execute([$data['player_id']]);

    echo json_encode(['success' => true]);
    exit;

  default:
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}
