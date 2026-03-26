<?php
require __DIR__.'/config.php';

$in = body_json();
$action = $in['action'] ?? '';

try {
  $pdo = db();

  if ($action === 'upsert') {
    $id = (int)($in['id'] ?? 0);
    if ($id <= 0) fail('bad_id');
    $telegram_id = isset($in['telegram_id']) ? (int)$in['telegram_id'] : null;
    $nickname = trim((string)($in['nickname'] ?? ''));
    if ($nickname === '') fail('bad_nick');

    // upsert by id
    $stmt = $pdo->prepare("INSERT INTO users (id, telegram_id, nickname) VALUES (:id, :tg, :nick)
      ON DUPLICATE KEY UPDATE telegram_id=VALUES(telegram_id), nickname=VALUES(nickname)");
    $stmt->execute([':id'=>$id, ':tg'=>$telegram_id, ':nick'=>$nickname]);
    ok(['id'=>$id]);
  }

  if ($action === 'update_nick') {
    $id = (int)($in['id'] ?? 0);
    if ($id <= 0) fail('bad_id');
    $nickname = trim((string)($in['nickname'] ?? ''));
    if ($nickname === '') fail('bad_nick');

    $stmt = $pdo->prepare("UPDATE users SET nickname=:nick WHERE id=:id");
    $stmt->execute([':nick'=>$nickname, ':id'=>$id]);
    ok(['id'=>$id,'nickname'=>$nickname]);
  }

  if ($action === 'get_by_tg') {
    $tg = (int)($in['telegram_id'] ?? 0);
    if ($tg <= 0) fail('bad_tg');
    $stmt = $pdo->prepare("SELECT * FROM users WHERE telegram_id=:tg LIMIT 1");
    $stmt->execute([':tg'=>$tg]);
    $u = $stmt->fetch();
    ok(['user'=>$u ?: null]);
  }

  if ($action === 'list') {
    $stmt = $pdo->query("SELECT * FROM users ORDER BY updated_at DESC");
    ok(['users'=>$stmt->fetchAll()]);
  }

  fail('bad_action');
} catch (Throwable $e) {
  fail('server_error', 500);
}
