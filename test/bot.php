<?php

$BOT_TOKEN = "8345546786:AAGy-s3bAcpuyzCzpOyIvnfAGSMgXyqQCXc";
$WEBAPP_URL = "https://raiseclubspb.ru/";

$update = json_decode(file_get_contents("php://input"), true);
if (!$update) { http_response_code(200); exit; }

// Обработка callback кнопок
if (isset($update["callback_query"])) {

    $callback = $update["callback_query"];
    $chat_id = $callback["message"]["chat"]["id"];
    $data = $callback["data"];

    if ($data === "instruction") {

        $instruction =
"📘 ИНСТРУКЦИЯ ПО ПРИЛОЖЕНИЮ RAISE CLUB

🔺 Бронирование слотов:
• Перейдите во вкладку с календарём (турниры);
• Выберите интересующий турнир;
• Ознакомьтесь с датой, временем, локацией и форматом;
• Нажмите «Участвовать» — слот закрепляется за вами;
• При необходимости можно отменить участие.

❗ Если игрок бронирует место и не приезжает,
дальнейшая возможность записи может быть ограничена.

🔺 Рейтинг:
• Вкладка рейтинга показывает общий лидерборд клуба;
• Можно сортировать и искать игроков;

🔺 Профиль:
• Переход через иконку профиля;
• Возможность изменить никнейм (1 раз);
• Просмотр личного рейтинга и истории игр.

🔺 Q&A:
• Ответы на часто задаваемые вопросы.

🔺 Support:
• Связь с администратором клуба.";

  sendMessage($BOT_TOKEN, $chat_id, $instruction);
    }

    answerCallback($BOT_TOKEN, $callback["id"]);
    http_response_code(200);
    exit;
}

// Обработка /start
$message = $update["message"] ?? null;
if (!$message) { http_response_code(200); exit; }

$chat_id = $message["chat"]["id"] ?? null;
$text = trim($message["text"] ?? "");

if (!$chat_id) { http_response_code(200); exit; }

if (stripos($text, "/start") === 0) {

    $welcome =
"Добро пожаловать в RAISE CLUB SPB 🏆

Это бот для входа в собственное приложение.

Откройте приложение, чтобы записаться на игру.";

    sendMessage($BOT_TOKEN, $chat_id, $welcome, [
        "inline_keyboard" => [
            [
                [
                    "text" => "🏆 Открыть приложение",
                    "web_app" => ["url" => $WEBAPP_URL]
                ]
            ],
            [
                [
                    "text" => "📘 Инструкция",
                    "callback_data" => "instruction"
                ]
            ]
        ]
    ]);
}

http_response_code(200);
exit;

function sendMessage($token, $chat_id, $text, $reply_markup = null) {
    $url = "https://api.telegram.org/bot{$token}/sendMessage";

    $payload = [
        "chat_id" => $chat_id,
        "text" => $text,
    ];

    if ($reply_markup) {
        $payload["reply_markup"] = json_encode($reply_markup, JSON_UNESCAPED_UNICODE);
    }

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_exec($ch);
    curl_close($ch);
}

function answerCallback($token, $callback_id) {
    $url = "https://api.telegram.org/bot{$token}/answerCallbackQuery";
    $payload = [
        "callback_query_id" => $callback_id
    ];

    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_exec($ch);
    curl_close($ch);
}