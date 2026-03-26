(function () {
  async function fetchSession() {
    const res = await fetch('./api/email-auth.php?action=session', {
      credentials: 'include',
      cache: 'no-store'
    });

    return await res.json();
  }

  function isTelegramApp() {
    return !!(
      window.Telegram &&
      window.Telegram.WebApp &&
      window.Telegram.WebApp.initDataUnsafe &&
      window.Telegram.WebApp.initDataUnsafe.user &&
      window.Telegram.WebApp.initDataUnsafe.user.id
    );
  }

  function shouldShowOnboarding(player) {
    if (!player) return false;

    // Уже завершал onboarding
    if (Number(player.onboarding_completed || 0) === 1) {
      return false;
    }

    return true;
  }

  function createOnboarding(player) {
    if (document.getElementById('onboardingOverlay')) {
      return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'onboardingOverlay';
    overlay.innerHTML = `
      <div style="
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,.88);
        z-index: 99998;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      ">
        <div style="
          width: 100%;
          max-width: 430px;
          background: linear-gradient(180deg, #221010 0%, #140909 100%);
          border: 1px solid rgba(255,255,255,.08);
          border-radius: 24px;
          padding: 22px;
          color: #fff;
          font-family: Inter, Arial, sans-serif;
          box-shadow: 0 24px 60px rgba(0,0,0,.45);
        ">
          <div style="font-size: 24px; font-weight: 900; margin-bottom: 8px;">
            Завершите регистрацию
          </div>

          <div style="font-size: 14px; opacity: .72; line-height: 1.5; margin-bottom: 12px;">
            Пролистайте соглашение до конца и введите свой ник.
          </div>

          <div
            id="agreementScroll"
            style="
              height: 220px;
              overflow-y: auto;
              border-radius: 16px;
              border: 1px solid rgba(255,255,255,.08);
              background: rgba(255,255,255,.04);
              padding: 14px;
              font-size: 13px;
              line-height: 1.55;
            "
          >
            <div style="font-weight: 700; margin-bottom: 10px;">Соглашение участника</div>
            <p>Я подтверждаю, что участвую в клубных мероприятиях добровольно.</p>
            <p>Мне понятно, что мероприятия носят некоммерческий и досуговый характер.</p>
            <p>Я обязуюсь соблюдать правила клуба и уважительно относиться к другим участникам.</p>
            <p>Я соглашаюсь с внутренними правилами регистрации, посещения и поведения на мероприятиях.</p>
            <p>Я даю согласие на обработку моих данных в объёме, необходимом для работы клуба и регистрации на события.</p>
            <p>Я подтверждаю, что ознакомился(ась) с данным текстом полностью.</p>
            <div style="margin-top: 16px; opacity: .7;">Конец соглашения</div>
          </div>

          <input
            id="onboardingNickname"
            type="text"
            maxlength="24"
            placeholder="Ваш ник"
            style="
              width: 100%;
              margin-top: 14px;
              padding: 14px;
              border-radius: 14px;
              border: 1px solid rgba(255,255,255,.12);
              background: rgba(255,255,255,.05);
              color: #fff;
              outline: none;
              box-sizing: border-box;
            "
          />

          <button
            id="onboardingSaveBtn"
            style="
              margin-top: 12px;
              width: 100%;
              border: 0;
              border-radius: 16px;
              padding: 15px 16px;
              cursor: pointer;
              font-size: 16px;
              font-weight: 800;
              background: #f3c56b;
              color: #1b0d0d;
            "
          >
            Продолжить
          </button>

          <div
            id="onboardingMsg"
            style="
              min-height: 20px;
              margin-top: 12px;
              font-size: 13px;
              line-height: 1.45;
            "
          ></div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const scrollBox = document.getElementById('agreementScroll');
    const nicknameInput = document.getElementById('onboardingNickname');
    const saveBtn = document.getElementById('onboardingSaveBtn');
    const msg = document.getElementById('onboardingMsg');

    function setMessage(text, ok = false) {
      msg.textContent = text || '';
      msg.style.color = ok ? '#86e3a1' : '#ff8a8a';
    }

    function scrolledToBottom() {
      return scrollBox.scrollTop + scrollBox.clientHeight >= scrollBox.scrollHeight - 4;
    }

    saveBtn.addEventListener('click', async () => {
      const nickname = (nicknameInput.value || '').trim();

      if (!scrolledToBottom()) {
        setMessage('Пожалуйста, пролистайте соглашение до конца');
        return;
      }

      if (!nickname) {
        setMessage('Введите ник');
        return;
      }

      saveBtn.disabled = true;
      setMessage('');

      try {
        const res = await fetch('./api/complete-onboarding.php', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ nickname })
        });

        const data = await res.json();

        if (!res.ok) {
          setMessage(data.error || 'Не удалось завершить регистрацию');
          return;
        }

        setMessage('Готово. Перезагружаем…', true);
        setTimeout(() => {
          window.location.reload();
        }, 300);
      } catch (e) {
        setMessage('Ошибка сети');
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  async function init() {
    try {
      const session = await fetchSession();
      const player = session && session.player ? session.player : null;

      if (!player) return;

      if (!shouldShowOnboarding(player)) {
        return;
      }

      createOnboarding(player);
    } catch (e) {
      // ignore
    }
  }

  window.addEventListener('load', init);
})();