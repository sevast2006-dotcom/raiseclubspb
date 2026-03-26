<?php
error_reporting(E_ALL);
ini_set('display_errors', 1);

require_once 'config.php';
session_start();

function returnError($message, $code = 400) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    error_log("players.php error: " . $message);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// ИЗМЕНЕНО: Разрешаем PUT для смены ника без админских прав
// Public: GET/POST. Admin only: DELETE. PUT разрешен всем для смены ника (с проверкой)
if ($method === 'DELETE' && empty($_SESSION['is_admin'])) {
    returnError('Unauthorized', 401);
}

try {
    $pdo = getDB();
} catch (Exception $e) {
    returnError('Database connection failed: ' . $e->getMessage(), 500);
}

// Check if `username` column exists (optional feature)
$hasUsername = false;
try {
    $stmtCols = $pdo->query("SHOW COLUMNS FROM players LIKE 'username'");
    $hasUsername = (bool)$stmtCols->fetch();
} catch (Exception $e) {
    $hasUsername = false;
}

// Check if `nickname_changed` column exists
$hasNicknameChanged = false;
try {
    $stmtCols = $pdo->query("SHOW COLUMNS FROM players LIKE 'nickname_changed'");
    $hasNicknameChanged = (bool)$stmtCols->fetch();
} catch (Exception $e) {
    $hasNicknameChanged = false;
}

header('Content-Type: application/json; charset=utf-8');

switch ($method) {

    /* =========================
       GET
    ========================== */
    case 'GET':
        try {
            if (isset($_GET['telegram_id'])) {
                $telegramId = $_GET['telegram_id'];

                $stmt = $pdo->prepare("SELECT * FROM players WHERE telegram_id = ? LIMIT 1");
                $stmt->execute([$telegramId]);
                $player = $stmt->fetch(PDO::FETCH_ASSOC);

                // ВАЖНО: можем “дозаполнить” username, если он пустой и пришёл в query
                if ($hasUsername && $player) {
                    $incomingUsername = isset($_GET['username']) ? trim((string)$_GET['username']) : '';
                    $currentUsername = isset($player['username']) ? trim((string)$player['username']) : '';

                    if ($currentUsername === '' && $incomingUsername !== '') {
                        $upd = $pdo->prepare("UPDATE players SET username = ? WHERE id = ?");
                        $upd->execute([$incomingUsername, (int)$player['id']]);
                        $player['username'] = $incomingUsername;
                    }
                }

                echo json_encode($player ? $player : null, JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (isset($_GET['id'])) {
                $stmt = $pdo->prepare("SELECT * FROM players WHERE id = ? LIMIT 1");
                $stmt->execute([$_GET['id']]);
                echo json_encode($stmt->fetch(PDO::FETCH_ASSOC), JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmt = $pdo->query("SELECT * FROM players ORDER BY points DESC, id DESC");
            echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC), JSON_UNESCAPED_UNICODE);
            exit;

        } catch (Exception $e) {
            returnError('Database error: ' . $e->getMessage(), 500);
        }
        break;


    /* =========================
       POST (создание игрока)
       - если игрок уже есть по telegram_id: возвращаем его, и если username пустой — обновляем
    ========================== */
    case 'POST':
        try {
            $input = file_get_contents('php://input');
            $data = json_decode($input, true);

            if (!$data) {
                returnError('Invalid JSON data', 400);
            }

            if (!isset($data['name']) || !isset($data['nickname'])) {
                returnError('name and nickname are required', 400);
            }

            $telegramId = (isset($data['telegram_id']) && $data['telegram_id']) ? $data['telegram_id'] : null;
            $name = trim((string)$data['name']);
            $nickname = trim((string)$data['nickname']);

            if ($name === '' || $nickname === '') {
                returnError('name and nickname cannot be empty', 400);
            }

            // === НОВАЯ ПРОВЕРКА: существует ли уже такой ник? ===
            $checkStmt = $pdo->prepare("SELECT id FROM players WHERE nickname = ?");
            $checkStmt->execute([$nickname]);
            if ($checkStmt->fetch()) {
                returnError('Этот ник уже занят другим игроком', 409);
            }
            // =================================================

            $username = null;
            if ($hasUsername && isset($data['username'])) {
                $u = trim((string)$data['username']);
                $username = ($u === '') ? null : $u;
            }

            // Если telegram_id есть — проверяем, нет ли уже игрока
            if ($telegramId !== null) {
                $stmt = $pdo->prepare("SELECT * FROM players WHERE telegram_id = ? LIMIT 1");
                $stmt->execute([$telegramId]);
                $existing = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($existing) {
                    // Дозаполняем username если пустой и пришёл новый
                    if ($hasUsername) {
                        $curU = isset($existing['username']) ? trim((string)$existing['username']) : '';
                        if (($curU === '' || $curU === '0') && $username !== null) {
                            $upd = $pdo->prepare("UPDATE players SET username = ? WHERE id = ?");
                            $upd->execute([$username, (int)$existing['id']]);
                            $existing['username'] = $username;
                        }
                    }

                    // (Опционально) можно дозаполнить name/nickname, если они пустые — но не трогаем чтобы не ломать
                    echo json_encode($existing, JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Создаём нового
            if ($hasUsername) {
                if ($hasNicknameChanged) {
                    $sql = "INSERT INTO players (telegram_id, username, name, nickname, points, tournaments_played, bounty, nickname_changed)
                            VALUES (?, ?, ?, ?, 0, 0, 0, FALSE)";
                    $stmt = $pdo->prepare($sql);
                    $ok = $stmt->execute([$telegramId, $username, $name, $nickname]);
                } else {
                    $sql = "INSERT INTO players (telegram_id, username, name, nickname, points, tournaments_played, bounty)
                            VALUES (?, ?, ?, ?, 0, 0, 0)";
                    $stmt = $pdo->prepare($sql);
                    $ok = $stmt->execute([$telegramId, $username, $name, $nickname]);
                }
            } else {
                if ($hasNicknameChanged) {
                    $sql = "INSERT INTO players (telegram_id, name, nickname, points, tournaments_played, bounty, nickname_changed)
                            VALUES (?, ?, ?, 0, 0, 0, FALSE)";
                    $stmt = $pdo->prepare($sql);
                    $ok = $stmt->execute([$telegramId, $name, $nickname]);
                } else {
                    $sql = "INSERT INTO players (telegram_id, name, nickname, points, tournaments_played, bounty)
                            VALUES (?, ?, ?, 0, 0, 0)";
                    $stmt = $pdo->prepare($sql);
                    $ok = $stmt->execute([$telegramId, $name, $nickname]);
                }
            }

            if (!$ok) {
                $error = $stmt->errorInfo();
                returnError('Insert failed: ' . ($error[2] ?? 'Unknown error'), 500);
            }

            echo json_encode(['id' => (int)$pdo->lastInsertId(), 'success' => true], JSON_UNESCAPED_UNICODE);
            exit;

        } catch (Exception $e) {
            returnError('Server error: ' . $e->getMessage(), 500);
        }
        break;


    /* =========================
       PUT (доступно для всех, но с проверкой ника)
    ========================== */
    case 'PUT':
        try {
            $data = json_decode(file_get_contents('php://input'), true);
            if (!$data || !isset($data['id'])) {
                returnError('id required', 400);
            }

            $id = (int)$data['id'];

            $fields = [];
            $params = [];

            // Обработка ника с проверкой на однократное изменение
            if (array_key_exists('nickname', $data)) {
                $nick = trim((string)$data['nickname']);
                if ($nick === '') returnError('nickname cannot be empty', 400);
                
                // === НОВАЯ ПРОВЕРКА: не занят ли этот ник другим игроком ===
                $checkStmt = $pdo->prepare("SELECT id FROM players WHERE nickname = ? AND id != ?");
                $checkStmt->execute([$nick, $id]);
                if ($checkStmt->fetch()) {
                    returnError('Этот ник уже занят другим игроком', 409);
                }
                // =========================================================
                
                // Проверяем, можно ли менять ник (только если еще не меняли)
                if ($hasNicknameChanged) {
                    $stmt = $pdo->prepare("SELECT nickname_changed FROM players WHERE id = ?");
                    $stmt->execute([$id]);
                    $player = $stmt->fetch(PDO::FETCH_ASSOC);
                    
                    if ($player && $player['nickname_changed']) {
                        returnError('Nickname can be changed only once', 403);
                    }
                    
                    $fields[] = "nickname = ?";
                    $params[] = $nick;
                    $fields[] = "nickname_changed = TRUE";
                    // name тоже обновляем для синхронизации
                    $fields[] = "name = ?";
                    $params[] = $nick;
                } else {
                    $fields[] = "nickname = ?";
                    $params[] = $nick;
                    $fields[] = "name = ?";
                    $params[] = $nick;
                }
            }

            if (array_key_exists('name', $data) && !array_key_exists('nickname', $data)) {
                $nm = trim((string)$data['name']);
                if ($nm === '') returnError('name cannot be empty', 400);
                $fields[] = "name = ?";
                $params[] = $nm;
            }

            if ($hasUsername && array_key_exists('username', $data)) {
                $u = trim((string)$data['username']);
                $fields[] = "username = ?";
                $params[] = ($u === '') ? null : $u;
            }

            if (array_key_exists('points', $data)) {
                $fields[] = "points = ?";
                $params[] = (int)$data['points'];
            }

            if (array_key_exists('bounty', $data)) {
                $fields[] = "bounty = ?";
                $params[] = (int)$data['bounty'];
            }

            if (!$fields) {
                returnError('Nothing to update', 400);
            }

            $params[] = $id;
            $sql = "UPDATE players SET " . implode(", ", $fields) . " WHERE id = ?";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);

            echo json_encode(['success' => true], JSON_UNESCAPED_UNICODE);
            exit;

        } catch (Exception $e) {
            returnError('Update error: ' . $e->getMessage(), 500);
        }
        break;


    /* =========================
       DELETE (только админ)
    ========================== */
    case 'DELETE':
        try {
            if (!isset($_GET['id'])) {
                returnError('id required', 400);
            }

            $stmt = $pdo->prepare("DELETE FROM players WHERE id = ?");
            $stmt->execute([$_GET['id']]);

            echo json_encode(['success' => true], JSON_UNESCAPED_UNICODE);
            exit;

        } catch (Exception $e) {
            returnError('Delete error: ' . $e->getMessage(), 500);
        }
        break;

    default:
        returnError('Method not allowed', 405);
}