<?php
// /api/admin_login.php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
  http_response_code(200);
  exit;
}

// Настройки cookie сессии (чуть безопаснее)
$secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
session_set_cookie_params([
  'lifetime' => 0,
  'path' => '/',
  'secure' => $secure,
  'httponly' => true,
  'samesite' => 'Lax',
]);

session_start();

// !!! СМЕНИ ПАРОЛЬ:
$ADMIN_PASSWORD = 'club123';

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'POST' && (($_GET['action'] ?? '') === 'logout')) {
  $_SESSION = [];

  if (ini_get("session.use_cookies")) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000,
      $params["path"],
      $params["domain"] ?? '',
      $params["secure"] ?? false,
      $params["httponly"] ?? true
    );
  }

  session_destroy();
  echo json_encode(['success' => true]);
  exit;
}

if ($method !== 'POST') {
  http_response_code(405);
  echo json_encode(['error' => 'Method not allowed']);
  exit;
}

$raw = file_get_contents('php://input');
$data = json_decode($raw, true);

$pass = $data['password'] ?? '';
if (!is_string($pass) || $pass === '') {
  http_response_code(400);
  echo json_encode(['error' => 'Password required']);
  exit;
}

if (!hash_equals($ADMIN_PASSWORD, $pass)) {
  http_response_code(401);
  echo json_encode(['error' => 'Invalid password']);
  exit;
}

$_SESSION['is_admin'] = true;

echo json_encode(['success' => true]);
