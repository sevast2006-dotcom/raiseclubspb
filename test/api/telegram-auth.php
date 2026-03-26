<?php
require_once 'config.php';
session_name(APP_SESSION_COOKIE);
session_start();

$pdo = getDB();

function failAndClose(string $message = 'Ошибка авторизации'): void {
    ?>
    <!DOCTYPE html>
    <html lang="ru">
    <head>
        <meta charset="UTF-8">
        <title>Ошибка входа</title>
        <style>
            body{font-family:Arial,sans-serif;background:#120808;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box}
            .box{max-width:420px;width:100%;background:#1A0B0B;border-radius:18px;padding:24px;text-align:center}
        </style>
    </head>
    <body>
        <div class="box">
            <h2 style="margin-top:0;">Ошибка</h2>
            <p><?php echo htmlspecialchars($message, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); ?></p>
        </div>
    </body>
    </html>
    <?php
    exit;
}

function telegramCheckAuth(array $authData): bool {
    if (empty($authData['hash'])) return false;

    $checkHash = $authData['hash'];
    unset($authData['hash']);

    ksort($authData);

    $dataCheckArr = [];
    foreach ($authData as $key => $value) {
        $dataCheckArr[] = $key . '=' . $value;
    }

    $dataCheckString = implode("\n", $dataCheckArr);
    $secretKey = hash('sha256', TG_BOT_TOKEN, true);
    $hash = hash_hmac('sha256', $dataCheckString, $secretKey);

    return hash_equals($hash, $checkHash);
}

if (!telegramCheckAuth($_GET)) {
    failAndClose('Telegram не подтвердил авторизацию.');
}

$authDate = isset($_GET['auth_date']) ? (int)$_GET['auth_date'] : 0;
if ($authDate <= 0 || (time() - $authDate) > 86400) {
    failAndClose('Слишком старая попытка входа. Попробуй ещё раз.');
}

$telegramId = isset($_GET['id']) ? (string)$_GET['id'] : '';
if ($telegramId === '') {
    failAndClose('Не передан telegram id.');
}

$username = isset($_GET['username']) ? trim((string)$_GET['username']) : null;
$firstName = isset($_GET['first_name']) ? trim((string)$_GET['first_name']) : '';
$lastName = isset($_GET['last_name']) ? trim((string)$_GET['last_name']) : '';
$displayName = trim($firstName . ' ' . $lastName);
if ($displayName === '') $displayName = $username ?: 'Telegram User';
$nickname = $username ?: $displayName;

try {
    $stmt = $pdo->prepare("SELECT * FROM players WHERE telegram_id = ? LIMIT 1");
    $stmt->execute([$telegramId]);
    $player = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$player) {
        $hasUsername = false;
        try {
            $check = $pdo->query("SHOW COLUMNS FROM players LIKE 'username'");
            $hasUsername = (bool)$check->fetch();
        } catch (Throwable $e) {
            $hasUsername = false;
        }

        if ($hasUsername) {
            $stmt = $pdo->prepare("INSERT INTO players (telegram_id, username, name, nickname, points, tournaments_played, bounty) VALUES (?, ?, ?, ?, 0, 0, 0)");
            $stmt->execute([$telegramId, $username, $displayName, $nickname]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO players (telegram_id, name, nickname, points, tournaments_played, bounty) VALUES (?, ?, ?, 0, 0, 0)");
            $stmt->execute([$telegramId, $displayName, $nickname]);
        }
        $playerId = (int)$pdo->lastInsertId();
    } else {
        $playerId = (int)$player['id'];

        if ($username !== null && $username !== '') {
            try {
                $check = $pdo->query("SHOW COLUMNS FROM players LIKE 'username'");
                $hasUsername = (bool)$check->fetch();
                if ($hasUsername) {
                    $upd = $pdo->prepare("UPDATE players SET username = COALESCE(NULLIF(username, ''), ?) WHERE id = ?");
                    $upd->execute([$username, $playerId]);
                }
            } catch (Throwable $e) {
            }
        }
    }

    $_SESSION['player_id'] = $playerId;
} catch (Throwable $e) {
    failAndClose('Ошибка базы данных: ' . $e->getMessage());
}
?>
<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <title>Успешный вход</title>
</head>
<body style="font-family:Arial,sans-serif;background:#120808;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box">
    <div style="max-width:420px;width:100%;background:#1A0B0B;border-radius:18px;padding:24px;text-align:center">
        <h2 style="margin-top:0;">Успешно</h2>
        <p>Вход через Telegram выполнен. Окно закроется автоматически.</p>
    </div>

    <script>
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: 'telegram_auth_success' }, '*');
          setTimeout(function(){ window.close(); }, 400);
        } else {
          setTimeout(function(){ window.location.href = '/test/'; }, 600);
        }
      } catch (e) {
        setTimeout(function(){ window.location.href = '/test/'; }, 600);
      }
    </script>
</body>
</html>