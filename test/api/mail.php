<?php
require_once 'config.php';

// Подключаем PHPMailer
require_once __DIR__ . '/PHPMailer/src/PHPMailer.php';
require_once __DIR__ . '/PHPMailer/src/SMTP.php';
require_once __DIR__ . '/PHPMailer/src/Exception.php';

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

function sendAuthCode($email, $code, $nickname = null) {
    $mail = new PHPMailer(true);
    
    try {
        // Настройки SMTP
        $mail->isSMTP();
        $mail->Host = MAIL_HOST;
        $mail->SMTPAuth = true;
        $mail->Username = MAIL_USERNAME;
        $mail->Password = MAIL_PASSWORD;
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
        $mail->Port = MAIL_PORT;
        
        // HELO имя
        $mail->Helo = 'raiseclubspb.ru';
        $mail->Sender = MAIL_USERNAME;
        
        // Отключаем проверку SSL для локальной разработки
        $mail->SMTPOptions = [
            'ssl' => [
                'verify_peer' => false,
                'verify_peer_name' => false,
                'allow_self_signed' => true
            ]
        ];
        
        // Отправитель
        $mail->setFrom(MAIL_FROM, MAIL_FROM_NAME);
        $mail->addAddress($email);
        
        // Содержимое
        $mail->isHTML(true);
        $mail->CharSet = 'UTF-8';
        $mail->Subject = "Код для входа в RAISE CLUB";
        
        $greeting = $nickname ? "Здравствуйте, {$nickname}!" : "Здравствуйте!";
        
        $mail->Body = "
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset='UTF-8'>
            <style>
                body { font-family: Arial, sans-serif; line-height: 1.6; }
                .code { font-size: 32px; font-weight: bold; color: #C9A959; letter-spacing: 3px; padding: 15px; background: #f5f5f5; border-radius: 8px; display: inline-block; margin: 10px 0; }
                .footer { font-size: 12px; color: #999; margin-top: 20px; border-top: 1px solid #eee; padding-top: 10px; }
            </style>
        </head>
        <body>
            <h2>🎮 RAISE CLUB</h2>
            <p>{$greeting}</p>
            <p>Ваш код для входа:</p>
            <div class='code'>{$code}</div>
            <p>Код действителен <strong>10 минут</strong>.</p>
            <p>Если вы не запрашивали код, просто проигнорируйте это письмо.</p>
            <div class='footer'>
                RAISE CLUB — спортивный покерный клуб<br>
                Санкт-Петербург, Кожевенная линия, 30<br>
                <a href='https://raiseclubspb.ru'>raiseclubspb.ru</a>
            </div>
        </body>
        </html>
        ";
        
        $mail->AltBody = "Ваш код для входа в RAISE CLUB: {$code}";
        
        $mail->send();
        return true;
        
    } catch (Exception $e) {
        error_log("Mail error: " . $mail->ErrorInfo);
        return false;
    }
}