<?php
require_once 'config.php';

session_start();

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

function json_out($data, $code = 200) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data, JSON_UNESCAPED_UNICODE);
  exit;
}

// Определяем какое поле времени реально есть: registered_at или created_at
function detect_time_column(PDO $pdo): string {
  static $cached = null;
  if ($cached) return $cached;

  try {
    $stmt = $pdo->query("SELECT DATABASE() as db");
    $db = $stmt->fetch()['db'] ?? null;
    if ($db) {
      $q = $pdo->prepare("
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'registrations'
          AND COLUMN_NAME IN ('registered_at','created_at')
      ");
      $q->execute([$db]);
      $cols = $q->fetchAll(PDO::FETCH_COLUMN);
      if (in_array('registered_at', $cols, true)) { $cached = 'registered_at'; return $cached; }
      if (in_array('created_at', $cols, true)) { $cached = 'created_at'; return $cached; }
    }
  } catch (Throwable $e) {
    // fallback ниже
  }

  $cached = 'registered_at';
  return $cached;
}

function players_has_username(PDO $pdo): bool {
  static $cached = null;
  if ($cached !== null) return $cached;
  try {
    $c = $pdo->query("SHOW COLUMNS FROM players LIKE 'username'");
    $cached = (bool)$c->fetch();
  } catch (Throwable $e) {
    $cached = false;
  }
  return $cached;
}

$timeCol = detect_time_column($pdo);

switch ($method) {

  /* =========================
     GET
  ========================== */
  case 'GET':

    if (isset($_GET['player_id'])) {
      $order = ($timeCol === 'registered_at') ? "r.registered_at DESC" : "r.created_at DESC";

      // добавим username/telegram_id для профиля тоже (не мешает)
      $hasUsername = players_has_username($pdo);
      $selectUsername = $hasUsername ? "p.username AS username" : "NULL AS username";

      $stmt = $pdo->prepare("
        SELECT r.*, t.title, t.date, t.time, t.seats, t.status as tournament_status,
               r.seat_status,
               p.telegram_id AS telegram_id,
               $selectUsername,
               p.nickname AS nickname,
               p.name AS name
        FROM registrations r
        JOIN tournaments t ON r.tournament_id = t.id
        JOIN players p ON r.player_id = p.id
        WHERE r.player_id = ?
        ORDER BY $order, r.id DESC
      ");
      $stmt->execute([$_GET['player_id']]);
      json_out($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    if (isset($_GET['tournament_id'])) {
      $hasUsername = players_has_username($pdo);
      $selectUsername = $hasUsername ? "p.username AS username" : "NULL AS username";

      $stmt = $pdo->prepare("
        SELECT r.*,
               p.telegram_id AS telegram_id,
               $selectUsername,
               p.nickname AS nickname,
               p.name AS name,
               p.photo_url,
               r.seat_status
        FROM registrations r
        JOIN players p ON r.player_id = p.id
        WHERE r.tournament_id = ?
        ORDER BY
          CASE WHEN r.waiting_position IS NULL THEN 0 ELSE 1 END,
          r.waiting_position ASC,
          r.id ASC
      ");
      $stmt->execute([$_GET['tournament_id']]);
      json_out($stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    // Все регистрации (если нужно) — добавим username и telegram_id тоже
    $hasUsername = players_has_username($pdo);
    $selectUsername = $hasUsername ? "p.username AS username" : "NULL AS username";

    $stmt = $pdo->query("
      SELECT r.*,
             p.telegram_id AS telegram_id,
             $selectUsername,
             p.nickname AS nickname,
             p.name AS name,
             t.title as tournament_title,
             r.seat_status
      FROM registrations r
      JOIN players p ON r.player_id = p.id
      JOIN tournaments t ON r.tournament_id = t.id
      ORDER BY r.id DESC
    ");
    json_out($stmt->fetchAll(PDO::FETCH_ASSOC));


  /* =========================
     POST (регистрация)
  ========================== */
  case 'POST':

    $data = json_decode(file_get_contents('php://input'), true);
    $playerId = isset($data['player_id']) ? (int)$data['player_id'] : 0;
    $tournamentId = isset($data['tournament_id']) ? (int)$data['tournament_id'] : 0;

    if ($playerId <= 0 || $tournamentId <= 0) {
      json_out(['error' => 'player_id and tournament_id required'], 400);
    }

    // Уже зарегистрирован?
    $stmt = $pdo->prepare("SELECT id FROM registrations WHERE player_id = ? AND tournament_id = ?");
    $stmt->execute([$playerId, $tournamentId]);
    if ($stmt->fetch()) {
      json_out(['error' => 'Already registered'], 409);
    }

    // Турнир существует?
    $stmt = $pdo->prepare("SELECT seats, max_players, status FROM tournaments WHERE id = ?");
    $stmt->execute([$tournamentId]);
    $tournament = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$tournament) {
      json_out(['error' => 'Tournament not found'], 404);
    }

    // Разрешаем запись только когда статус турнира ACTIVE
    $tStatus = strtolower((string)($tournament['status'] ?? ''));
    if ($tStatus !== 'active') {
      json_out(['error' => 'Registration is available only for active tournaments'], 403);
    }

    $limit = (int)($tournament['max_players'] ?: $tournament['seats']);

    // Сколько уже в основном списке
    $stmt = $pdo->prepare("
      SELECT COUNT(*) as count
      FROM registrations
      WHERE tournament_id = ? AND waiting_position IS NULL
    ");
    $stmt->execute([$tournamentId]);
    $registeredCount = (int)($stmt->fetch(PDO::FETCH_ASSOC)['count'] ?? 0);

    $isWaiting = ($limit > 0 && $registeredCount >= $limit);
    $waitingPosition = null;

    if ($isWaiting) {
      $stmt = $pdo->prepare("
        SELECT MAX(waiting_position) as max_pos
        FROM registrations
        WHERE tournament_id = ? AND waiting_position IS NOT NULL
      ");
      $stmt->execute([$tournamentId]);
      $maxPos = (int)($stmt->fetch(PDO::FETCH_ASSOC)['max_pos'] ?? 0);
      $waitingPosition = $maxPos + 1;
    }

    $status = $isWaiting ? 'waiting' : 'registered';

    try {
      if ($timeCol === 'registered_at') {
        $stmt = $pdo->prepare("
          INSERT INTO registrations (player_id, tournament_id, status, waiting_position, registered_at, seat_status)
          VALUES (?, ?, ?, ?, NOW(), 'pending')
        ");
      } else {
        $stmt = $pdo->prepare("
          INSERT INTO registrations (player_id, tournament_id, status, waiting_position, created_at, seat_status)
          VALUES (?, ?, ?, ?, NOW(), 'pending')
        ");
      }
      $stmt->execute([$playerId, $tournamentId, $status, $waitingPosition]);
    } catch (Throwable $e) {
      try {
        if ($timeCol === 'registered_at') {
          $stmt = $pdo->prepare("
            INSERT INTO registrations (player_id, tournament_id, status, waiting_position, created_at, seat_status)
            VALUES (?, ?, ?, ?, NOW(), 'pending')
          ");
        } else {
          $stmt = $pdo->prepare("
            INSERT INTO registrations (player_id, tournament_id, status, waiting_position, registered_at, seat_status)
            VALUES (?, ?, ?, ?, NOW(), 'pending')
          ");
        }
        $stmt->execute([$playerId, $tournamentId, $status, $waitingPosition]);
      } catch (Throwable $e2) {
        json_out(['error' => 'Insert failed: ' . $e2->getMessage()], 500);
      }
    }

    json_out([
      'success' => true,
      'isWaiting' => $isWaiting,
      'waitingPosition' => $waitingPosition
    ]);


  /* =========================
     PUT (promote) — только админ
  ========================== */
  case 'PUT':

    if (empty($_SESSION['is_admin'])) {
      json_out(['error' => 'Unauthorized'], 401);
    }

    $data = json_decode(file_get_contents('php://input'), true);

    // Обновление статуса посадки
    if (($data['action'] ?? '') === 'update_seat_status') {
      $regId = (int)($data['registration_id'] ?? 0);
      $seatStatus = $data['seat_status'] ?? 'pending';

      if (!in_array($seatStatus, ['pending', 'waiting_for_seat', 'seated'], true)) {
        json_out(['error' => 'Invalid seat status'], 400);
      }

      $stmt = $pdo->prepare("UPDATE registrations SET seat_status = ? WHERE id = ?");
      $stmt->execute([$seatStatus, $regId]);

      json_out(['success' => true]);
      exit;
    }

    if (($data['action'] ?? '') !== 'promote' || empty($data['id'])) {
      json_out(['error' => 'Unknown action'], 400);
    }

    $id = (int)$data['id'];

    $pdo->beginTransaction();
    try {
      $stmt = $pdo->prepare("SELECT * FROM registrations WHERE id = ?");
      $stmt->execute([$id]);
      $reg = $stmt->fetch(PDO::FETCH_ASSOC);

      if (!$reg || $reg['waiting_position'] === null) {
        $pdo->commit();
        json_out(['success' => true]);
      }

      $stmt = $pdo->prepare("UPDATE registrations SET status='registered', waiting_position=NULL WHERE id=?");
      $stmt->execute([$id]);

      $stmt = $pdo->prepare("
        UPDATE registrations
        SET waiting_position = waiting_position - 1
        WHERE tournament_id = ? AND waiting_position > ?
      ");
      $stmt->execute([(int)$reg['tournament_id'], (int)$reg['waiting_position']]);

      $pdo->commit();
      json_out(['success' => true]);
    } catch (Throwable $e) {
      $pdo->rollBack();
      json_out(['error' => 'Promote failed'], 500);
    }


  /* =========================
     DELETE (отмена участия) — публично
     + авто-перенос первого из очереди
  ========================== */
  case 'DELETE':

    $data = json_decode(file_get_contents('php://input'), true);
    $playerId = isset($data['player_id']) ? (int)$data['player_id'] : 0;
    $tournamentId = isset($data['tournament_id']) ? (int)$data['tournament_id'] : 0;

    if ($playerId <= 0 || $tournamentId <= 0) {
      json_out(['error' => 'player_id and tournament_id required'], 400);
    }

    $pdo->beginTransaction();
    try {
      $stmt = $pdo->prepare("SELECT * FROM registrations WHERE player_id = ? AND tournament_id = ?");
      $stmt->execute([$playerId, $tournamentId]);
      $reg = $stmt->fetch(PDO::FETCH_ASSOC);

      if (!$reg) {
        $pdo->rollBack();
        json_out(['error' => 'Registration not found'], 404);
      }

      $wasWaiting = ($reg['waiting_position'] !== null);
      $pos = $reg['waiting_position'];

      // удаляем регистрацию
      $stmt = $pdo->prepare("DELETE FROM registrations WHERE player_id = ? AND tournament_id = ?");
      $stmt->execute([$playerId, $tournamentId]);

      if (!$wasWaiting) {
        // освободилось место в основном списке → поднимаем первого из очереди
        $stmt = $pdo->prepare("
          SELECT id FROM registrations
          WHERE tournament_id = ? AND waiting_position = 1
          LIMIT 1
        ");
        $stmt->execute([$tournamentId]);
        $next = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($next) {
          $stmt = $pdo->prepare("
            UPDATE registrations
            SET status='registered', waiting_position=NULL
            WHERE id = ?
          ");
          $stmt->execute([(int)$next['id']]);

          // сдвигаем остальных
          $stmt = $pdo->prepare("
            UPDATE registrations
            SET waiting_position = waiting_position - 1
            WHERE tournament_id = ? AND waiting_position > 1
          ");
          $stmt->execute([$tournamentId]);
        }
      } else {
        // удалили из очереди → сдвигаем очередь
        $stmt = $pdo->prepare("
          UPDATE registrations
          SET waiting_position = waiting_position - 1
          WHERE tournament_id = ? AND waiting_position > ?
        ");
        $stmt->execute([$tournamentId, (int)$pos]);
      }

      $pdo->commit();
      json_out(['success' => true]);
    } catch (Throwable $e) {
      $pdo->rollBack();
      json_out(['error' => 'Delete failed'], 500);
    }


  default:
    json_out(['error' => 'Method not allowed'], 405);
}
