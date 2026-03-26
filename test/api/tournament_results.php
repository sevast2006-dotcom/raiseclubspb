<?php
require_once 'config.php';
session_start();

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

function json_out($data, $code = 200){
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data);
  exit;
}

function require_admin(){
  if(empty($_SESSION['is_admin'])){
    json_out(['error'=>'Unauthorized'],401);
  }
}

function recompute_player_totals(PDO $pdo, int $playerId){
  // Суммируем все очки и баунти игрока по всем турнирам
  $stmt = $pdo->prepare("
    SELECT 
      COALESCE(SUM(points),0) as total_points,
      COALESCE(SUM(bounty),0) as total_bounty,
      COUNT(DISTINCT tournament_id) as tournaments_count
    FROM tournament_results
    WHERE player_id=?
  ");
  $stmt->execute([$playerId]);
  $r = $stmt->fetch();

  // Обновляем общую статистику игрока
  $stmt = $pdo->prepare("
    UPDATE players 
    SET points = ?, 
        bounty = ?, 
        tournaments_played = ?
    WHERE id = ?
  ");
  $stmt->execute([
    (int)$r['total_points'],
    (int)$r['total_bounty'],
    (int)$r['tournaments_count'],
    $playerId
  ]);
  
  error_log("Player {$playerId} totals updated: points={$r['total_points']}, bounty={$r['total_bounty']}, tournaments={$r['tournaments_count']}");
}

switch($method){
  case 'GET':
    if(isset($_GET['tournament_id'])){
      $tid=(int)$_GET['tournament_id'];
      $stmt=$pdo->prepare("
        SELECT tr.*, p.nickname, p.name
        FROM tournament_results tr
        JOIN players p ON p.id=tr.player_id
        WHERE tr.tournament_id=?
        ORDER BY 
          CASE WHEN tr.place IS NULL THEN 1 ELSE 0 END,
          tr.place ASC
      ");
      $stmt->execute([$tid]);
      json_out($stmt->fetchAll());
    }

    if(isset($_GET['player_id'])){
      $pid=(int)$_GET['player_id'];
      $stmt=$pdo->prepare("
        SELECT tr.*, t.title, t.date, t.status
        FROM tournament_results tr
        JOIN tournaments t ON t.id=tr.tournament_id
        WHERE tr.player_id=?
        ORDER BY t.date DESC
      ");
      $stmt->execute([$pid]);
      json_out($stmt->fetchAll());
    }

    json_out([]);
    break;

  case 'POST':
  case 'PUT':
    require_admin();

    $data=json_decode(file_get_contents('php://input'),true);

    $tid=(int)($data['tournament_id']??0);
    $pid=(int)($data['player_id']??0);

    if(!$tid||!$pid){
      json_out(['error'=>'tournament_id and player_id required'],400);
    }

    $points=(int)($data['points']??0);
    $bounty=(int)($data['bounty']??0);
    $place=array_key_exists('place',$data)
      ? ($data['place']===null?null:(int)$data['place'])
      : null;

    // Сохраняем или обновляем результат турнира
    $stmt=$pdo->prepare("
      INSERT INTO tournament_results
      (tournament_id, player_id, points, bounty, place)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        points=VALUES(points),
        bounty=VALUES(bounty),
        place=VALUES(place)
    ");
    $stmt->execute([$tid,$pid,$points,$bounty,$place]);

    // Пересчитываем общую статистику игрока
    recompute_player_totals($pdo,$pid);

    json_out(['success'=>true]);
    break;

  case 'DELETE':
    require_admin();

    $data=json_decode(file_get_contents('php://input'),true);
    $tid=(int)($data['tournament_id']??0);
    $pid=(int)($data['player_id']??0);

    if(!$tid||!$pid){
      json_out(['error'=>'tournament_id and player_id required'],400);
    }

    $stmt=$pdo->prepare("DELETE FROM tournament_results WHERE tournament_id=? AND player_id=?");
    $stmt->execute([$tid,$pid]);

    // Пересчитываем общую статистику игрока
    recompute_player_totals($pdo,$pid);

    json_out(['success'=>true]);
    break;

  default:
    json_out(['error'=>'Method not allowed'],405);
}