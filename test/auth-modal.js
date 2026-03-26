(function () {
  let authInProgress = false;

  async function isTelegramWebApp() {
    return !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);
  }

  async function isLoggedIn() {
    try {
      const res = await fetch('./api/email-auth.php?action=session', {
        credentials: 'include',
        cache: 'no-store'
      });
      const data = await res.json();
      return !!data.authenticated;
    } catch (e) {
      return false;
    }
  }

  function removeModal() {
    const old = document.getElementById('authChoiceModal');
    if (old) old.remove();
  }

  function createModal() {
    if (authInProgress) return;
    if (document.getElementById('authChoiceModal')) return;

    const overlay = document.createElement('div');
    overlay.id = 'authChoiceModal';
    overlay.innerHTML = `
      <div style="position: fixed; inset: 0; background: rgba(0,0,0,.72); display: flex; align-items: center; justify-content: center; z-index: 99999; padding: 20px;">
        <div style="width: 100%; max-width: 420px; background: linear-gradient(180deg, #221010 0%, #140909 100%); color: #fff; border-radius: 22px; padding: 22px; box-shadow: 0 20px 60px rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.08); font-family: Inter, sans-serif;">
          <div id="authStepChoice">
            <div style="font-size: 24px; font-weight: 800; margin-bottom: 8px;">Вход</div>
            <div style="font-size: 14px; opacity: .72; margin-bottom: 18px;">Выберите удобный способ входа</div>

            <button id="authChooseEmail" style="width: 100%; border: 0; border-radius: 14px; padding: 14px 16px; font-size: 16px; font-weight: 700; cursor: pointer; margin-bottom: 12px; background: #f3c56b; color: #1b0d0d;">
              Войти по email
            </button>

            <button id="authChooseTelegram" style="width: 100%; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.04); color: #fff; border-radius: 14px; padding: 14px 16px; font-size: 16px; font-weight: 700; cursor: pointer;">
              Войти через Telegram
            </button>
          </div>

          <div id="authStepEmail" style="display:none;">
            <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
              <button id="authBackFromEmail" style="border:0; background: transparent; color:#fff; font-size:18px; cursor:pointer; padding:0;">←</button>
              <div style="font-size: 22px; font-weight: 800;">Вход по email</div>
            </div>

            <div style="font-size: 14px; opacity: .72; margin-bottom: 14px;">Введите email, получите код и войдите в свой аккаунт</div>

            <input id="modalEmailInput" type="email" placeholder="your@email.com" style="width: 100%; box-sizing: border-box; border-radius: 12px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 14px; outline: none; margin-bottom: 10px;">

            <button id="modalEmailSendBtn" style="width: 100%; border: 0; border-radius: 12px; padding: 14px; font-size: 15px; font-weight: 700; cursor: pointer; margin-bottom: 10px; background: #f3c56b; color: #1b0d0d;">
              Получить код
            </button>

            <div id="modalCodeWrap" style="display:none;">
              <input id="modalEmailCodeInput" type="text" maxlength="6" placeholder="Код из письма" style="width: 100%; box-sizing: border-box; border-radius: 12px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; padding: 14px; outline: none; margin-bottom: 10px;">
              <button id="modalEmailVerifyBtn" style="width: 100%; border: 0; border-radius: 12px; padding: 14px; font-size: 15px; font-weight: 700; cursor: pointer; background: #f3c56b; color: #1b0d0d;">
                Войти
              </button>
            </div>

            <div id="modalEmailMsg" style="margin-top:12px; font-size:13px; opacity:.82;"></div>
          </div>

          <div id="authStepTelegram" style="display:none;">
            <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
              <button id="authBackFromTelegram" style="border:0; background: transparent; color:#fff; font-size:18px; cursor:pointer; padding:0;">←</button>
              <div style="font-size: 22px; font-weight: 800;">Вход через Telegram</div>
            </div>

            <div style="font-size: 14px; opacity: .72; margin-bottom: 14px;">Откроется отдельное окно авторизации через Telegram</div>

            <button id="openTelegramPopupBtn" style="width: 100%; border: 0; border-radius: 12px; padding: 14px; font-size: 15px; font-weight: 700; cursor: pointer; background: #229ED9; color: white; margin-bottom: 10px;">
              Открыть вход через Telegram
            </button>

            <div style="font-size: 12px; opacity: .68; line-height:1.45;">Если окно не откроется, отключите блокировку всплывающих окон для сайта.</div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const choice = overlay.querySelector('#authStepChoice');
    const emailStep = overlay.querySelector('#authStepEmail');
    const tgStep = overlay.querySelector('#authStepTelegram');

    const showChoice = () => {
      choice.style.display = 'block';
      emailStep.style.display = 'none';
      tgStep.style.display = 'none';
    };

    const showEmail = () => {
      choice.style.display = 'none';
      emailStep.style.display = 'block';
      tgStep.style.display = 'none';
    };

    const showTelegram = () => {
      choice.style.display = 'none';
      emailStep.style.display = 'none';
      tgStep.style.display = 'block';
    };

    overlay.querySelector('#authChooseEmail').onclick = showEmail;
    overlay.querySelector('#authChooseTelegram').onclick = showTelegram;
    overlay.querySelector('#authBackFromEmail').onclick = showChoice;
    overlay.querySelector('#authBackFromTelegram').onclick = showChoice;

    overlay.querySelector('#openTelegramPopupBtn').onclick = () => {
      authInProgress = true;
      const popup = window.open(
        './telegram-login.html',
        'tgLoginPopup',
        'width=520,height=720,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes'
      );
      if (!popup) {
        authInProgress = false;
        alert('Браузер заблокировал всплывающее окно. Разреши pop-up для сайта и попробуй ещё раз.');
      }
    };

    const msg = overlay.querySelector('#modalEmailMsg');
    const emailInput = overlay.querySelector('#modalEmailInput');
    const codeInput = overlay.querySelector('#modalEmailCodeInput');
    const codeWrap = overlay.querySelector('#modalCodeWrap');

    overlay.querySelector('#modalEmailSendBtn').onclick = async () => {
      const email = (emailInput.value || '').trim();
      msg.textContent = '';

      if (!email) {
        msg.textContent = 'Введите email';
        return;
      }

      try {
        const res = await fetch('./api/email-auth.php?action=send_login_code', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });

        const data = await res.json();

        if (!res.ok) {
          msg.textContent = data.error || 'Ошибка отправки кода';
          return;
        }

        codeWrap.style.display = 'block';
        msg.textContent = 'Код отправлен на почту';
      } catch (e) {
        msg.textContent = 'Не удалось отправить код';
      }
    };

    overlay.querySelector('#modalEmailVerifyBtn').onclick = async () => {
      const email = (emailInput.value || '').trim();
      const code = (codeInput.value || '').trim();
      msg.textContent = '';

      if (!email || !code) {
        msg.textContent = 'Введите email и код';
        return;
      }

      try {
        const res = await fetch('./api/email-auth.php?action=verify_login_code', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code })
        });

        const data = await res.json();

        if (!res.ok) {
          msg.textContent = data.error || 'Ошибка входа';
          return;
        }

        removeModal();
        window.location.reload();
      } catch (e) {
        msg.textContent = 'Не удалось выполнить вход';
      }
    };
  }

  window.addEventListener('message', async function (event) {
    if (event && event.data && event.data.type === 'telegram_auth_success') {
      authInProgress = true;
      removeModal();

      setTimeout(async () => {
        const loggedIn = await isLoggedIn();
        if (loggedIn) {
          window.location.reload();
        } else {
          authInProgress = false;
          createModal();
        }
      }, 500);
    }
  });

  window.addEventListener('load', async () => {
    const inTelegram = await isTelegramWebApp();
    if (inTelegram) return;

    const loggedIn = await isLoggedIn();
    if (loggedIn) return;

    createModal();
  });
})();