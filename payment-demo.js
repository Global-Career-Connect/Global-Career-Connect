(() => {
  const { COPY, REGISTRATION_FEE_KES, PAYMENT_TIMEOUT_SECONDS, MAX_ATTEMPTS, RETRY_COOLDOWN_SECONDS } = window.GCC_PAYMENT_CONFIG;
  const $ = (id) => document.getElementById(id);
  $('demoTestMode').textContent = COPY.demoBanner;
  $('demoTitle').textContent = COPY.demoTitle;
  $('demoApplicant').textContent = `${COPY.demoApplicant} · ${COPY.demoPhone}`;
  $('demoWarning').textContent = COPY.warning;
  $('demoPayButton').textContent = COPY.demoButton;
  $('demoHomeLink').textContent = COPY.demoHomeLink;

  let dialog;
  $('demoPayButton').addEventListener('click', () => {
    if (!dialog) {
      dialog = window.GCC_PAYMENT_SIM.createPaymentDialog({
        mode: 'simulated',
        phone: COPY.demoPhone,
        reference: 'TEST-DEMO',
        amountKes: REGISTRATION_FEE_KES,
        timeoutSeconds: PAYMENT_TIMEOUT_SECONDS,
        maxAttempts: MAX_ATTEMPTS,
        retryCooldownSeconds: RETRY_COOLDOWN_SECONDS
      });
    }
    dialog.open();
  });
})();
