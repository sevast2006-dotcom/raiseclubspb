<?php
// /api/admin_auth.php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
  http_response_code(200);
  exit;
}

session_start();

$ok = !empty($_SESSION['is_admin']);
if (!$ok) {
  http_response_code(401);
}

echo json_encode(['authenticated' => $ok]);
