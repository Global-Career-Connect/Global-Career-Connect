(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_PAYMENT_CONFIG = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DEFAULT_PAYMENTS_MODE = 'off';
  const PAYMENT_SESSION_KEY = 'gcc-payments-simulated';
  const REGISTRATION_FEE_KES = 500; // The proposed fee is unconfirmed.
  const PAYMENT_TIMEOUT_SECONDS = 60;
  const MAX_ATTEMPTS = 3;
  const RETRY_COOLDOWN_SECONDS = 30;

  const COPY = Object.freeze({
    testMode: 'TEST MODE / SIMULATED, no money moves',
    warning: 'This is a test screen. Never enter your real M-Pesa PIN on a website.',
    dialogTitle: 'M-Pesa registration fee',
    confirmIntro: 'Confirm the number for this test payment.',
    amount: 'Amount',
    phone: 'Phone number',
    sendPrompt: 'Send M-Pesa prompt',
    changeNumber: 'Change number',
    saveNumber: 'Use this number',
    invalidPhone: 'Enter a valid Kenyan phone number.',
    requestLine: "We'll send a payment request to your phone.",
    sending: 'Sending test request...',
    waiting: "Check your phone for the M-Pesa prompt. Don't close this page.",
    mockPrompt: 'Pay KSh 500 to Global Career Connect',
    simulatorHeading: 'Simulator',
    approve: 'Approve',
    cancel: 'Cancel',
    wrongPin: 'Wrong PIN',
    insufficientFunds: 'Insufficient funds',
    letItTimeOut: 'Let it time out',
    failRequest: 'Fail the request',
    success: 'Payment received',
    insufficientFundsResult: 'Not enough M-Pesa balance',
    cancelled: 'Request cancelled',
    wrongPinResult: 'Wrong PIN entered',
    timeout: 'No response from phone',
    requestFailed: "We couldn't send the request",
    applicationSaved: 'Your application is saved.',
    simulatedNoMoney: 'SIMULATED, no money moved',
    receipt: 'Test receipt reference',
    attempts: 'Attempt',
    of: 'of',
    tryAgain: 'Try again',
    tryAgainCountdown: 'Try again in',
    tryLater: 'Please try again later or contact support.',
    changeNumberLabel: 'Enter a different Kenyan phone number',
    configuredError: 'Payments are not configured.',
    close: 'Close payment dialog',
    demoBanner: 'TEST MODE, SIMULATED, no money moves',
    demoTitle: 'Payment screen demo',
    demoApplicant: 'Test Applicant',
    demoPhone: '0712 345 678',
    demoButton: 'Pay registration fee',
    demoHomeLink: 'Back to Global Career Connect',
    dialogDescription: 'Simulated M-Pesa registration payment'
  });

  function resolvePaymentsMode({
    configuredMode = DEFAULT_PAYMENTS_MODE,
    search = '',
    storage
  } = {}) {
    const supportedModes = ['off', 'simulated', 'sandbox', 'live'];
    if (!supportedModes.includes(configuredMode)) return 'off';

    if (configuredMode === 'sandbox' || configuredMode === 'live') return configuredMode;

    let requested = false;
    try {
      requested = new URLSearchParams(search).get('payments') === 'simulated';
      if (requested) storage?.setItem(PAYMENT_SESSION_KEY, 'simulated');
      else requested = storage?.getItem(PAYMENT_SESSION_KEY) === 'simulated';
    } catch {
      // The URL flag still enables the current page if tab storage is unavailable.
      requested = new URLSearchParams(search).get('payments') === 'simulated';
    }

    return requested ? 'simulated' : 'off';
  }

  return {
    COPY,
    DEFAULT_PAYMENTS_MODE,
    MAX_ATTEMPTS,
    PAYMENT_SESSION_KEY,
    PAYMENT_TIMEOUT_SECONDS,
    REGISTRATION_FEE_KES,
    RETRY_COOLDOWN_SECONDS,
    resolvePaymentsMode
  };
});

const PAYMENTS_MODE = GCC_PAYMENT_CONFIG.resolvePaymentsMode({
  search: typeof window !== 'undefined' ? window.location.search : '',
  storage: typeof window !== 'undefined'
    ? (() => { try { return window.sessionStorage; } catch { return undefined; } })()
    : undefined
});
if (typeof window !== 'undefined') window.GCC_PAYMENT_CONFIG.PAYMENTS_MODE = PAYMENTS_MODE;
const {
  COPY,
  MAX_ATTEMPTS,
  PAYMENT_TIMEOUT_SECONDS,
  REGISTRATION_FEE_KES,
  RETRY_COOLDOWN_SECONDS
} = GCC_PAYMENT_CONFIG;
