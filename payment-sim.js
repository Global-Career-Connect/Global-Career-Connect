(function (root, factory) {
  const config = root.GCC_PAYMENT_CONFIG
    || (typeof module !== 'undefined' && module.exports ? require('./payment-config') : null);
  const api = factory(config?.COPY || {});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_PAYMENT_SIM = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (COPY) {
  const OUTCOME_MAP = Object.freeze({
    success: { resultCode: 0, message: COPY.success },
    insufficientFunds: { resultCode: 1, message: COPY.insufficientFundsResult },
    cancelled: { resultCode: 1032, message: COPY.cancelled },
    wrongPin: { resultCode: 2001, message: COPY.wrongPinResult },
    timeout: { resultCode: 1037, message: COPY.timeout },
    requestFailed: { resultCode: null, message: COPY.requestFailed }
  }); // Verify these result codes against current Daraja docs before using a real provider.

  function createSimulatedProvider() {
    const requests = new Map();
    let nextRequestId = 1;

    return {
      async initiate({ phone, amountKes, reference }) {
        if (!phone || !Number.isInteger(amountKes) || !reference) {
          throw new TypeError('Payment request details are invalid.');
        }
        const checkoutRequestId = `SIM-${nextRequestId++}`;
        requests.set(checkoutRequestId, { state: 'pending' });
        return { checkoutRequestId };
      },
      async getStatus(checkoutRequestId) {
        const result = requests.get(checkoutRequestId);
        if (!result) throw new Error('The simulated payment request was not found.');
        return result;
      },
      setOutcome(checkoutRequestId, outcomeKey) {
        const outcome = OUTCOME_MAP[outcomeKey];
        if (!outcome || !requests.has(checkoutRequestId)) return false;
        const receipt = outcomeKey === 'success'
          ? `TEST${Math.random().toString(36).slice(2, 10).toUpperCase()}`
          : undefined;
        requests.set(checkoutRequestId, {
          state: outcomeKey === 'success' ? 'success' : 'failed',
          resultCode: outcome.resultCode,
          message: outcome.message,
          ...(receipt ? { receipt } : {})
        });
        return true;
      }
    };
  }

  function createPaymentSession({
    provider,
    timeoutSeconds,
    maxAttempts,
    retryCooldownSeconds,
    pollIntervalSeconds = 3,
    initialAttempts = 0,
    onAttempt = () => {},
    timers = globalThis
  }) {
    const listeners = new Set();
    let intervalId = null;
    let closed = false;
    let elapsedSeconds = 0;
    let state = {
      phase: 'confirm',
      attempts: initialAttempts,
      remainingSeconds: 0,
      cooldownSeconds: 0,
      outcome: null,
      receipt: '',
      checkoutRequestId: ''
    };

    function snapshot() {
      return { ...state };
    }

    function notify() {
      const current = snapshot();
      listeners.forEach((listener) => listener(current));
    }

    function stopInterval() {
      if (intervalId !== null) {
        timers.clearInterval(intervalId);
        intervalId = null;
      }
    }

    function setResult(outcomeKey, result = {}) {
      stopInterval();
      state = {
        ...state,
        phase: 'result',
        outcome: outcomeKey,
        receipt: result.receipt || '',
        remainingSeconds: 0,
        cooldownSeconds: outcomeKey === 'success' || state.attempts >= maxAttempts
          ? 0
          : retryCooldownSeconds
      };
      notify();
      if (state.cooldownSeconds) {
        intervalId = timers.setInterval(() => {
          if (closed) return stopInterval();
          state.cooldownSeconds = Math.max(0, state.cooldownSeconds - 1);
          notify();
          if (!state.cooldownSeconds) stopInterval();
        }, 1000);
      }
    }

    function finishFromStatus(result) {
      const entry = Object.entries(OUTCOME_MAP).find(([, outcome]) => (
        outcome.resultCode === result.resultCode
      ));
      if (entry) setResult(entry[0], result);
      else setResult('requestFailed');
    }

    async function poll() {
      if (closed || state.phase !== 'waiting') return;
      try {
        const result = await provider.getStatus(state.checkoutRequestId);
        if (closed || state.phase !== 'waiting' || result.state === 'pending') return;
        finishFromStatus(result);
      } catch {
        if (!closed && state.phase === 'waiting') setResult('requestFailed');
      }
    }

    function startWaiting() {
      elapsedSeconds = 0;
      state = {
        ...state,
        phase: 'waiting',
        remainingSeconds: timeoutSeconds
      };
      notify();
      intervalId = timers.setInterval(() => {
        if (closed || state.phase !== 'waiting') return stopInterval();
        elapsedSeconds += 1;
        state.remainingSeconds = Math.max(0, timeoutSeconds - elapsedSeconds);
        notify();

        if (state.remainingSeconds === 0) {
          provider.setOutcome?.(state.checkoutRequestId, 'timeout');
          poll();
        } else if (elapsedSeconds % pollIntervalSeconds === 0) {
          poll();
        }
      }, 1000);
    }

    return {
      getState: snapshot,
      subscribe(listener) {
        listeners.add(listener);
        listener(snapshot());
        return () => listeners.delete(listener);
      },
      async send({ phone, amountKes, reference }) {
        if (closed || state.phase === 'sending' || state.phase === 'waiting'
          || state.phase === 'result' && state.cooldownSeconds > 0
          || state.attempts >= maxAttempts) return false;

        state = { ...state, phase: 'sending', outcome: null, receipt: '' };
        state.attempts += 1;
        onAttempt(state.attempts);
        notify();
        try {
          const result = await provider.initiate({ phone, amountKes, reference });
          if (closed) return false;
          state.checkoutRequestId = result.checkoutRequestId;
          startWaiting();
          return true;
        } catch {
          if (!closed) setResult('requestFailed');
          return false;
        }
      },
      async chooseOutcome(outcomeKey) {
        if (closed || state.phase !== 'waiting' || !provider.setOutcome) return false;
        const accepted = provider.setOutcome(state.checkoutRequestId, outcomeKey);
        if (accepted) await poll();
        return accepted;
      },
      close() {
        closed = true;
        stopInterval();
        listeners.clear();
      }
    };
  }

  function createPaymentDialog({
    mode,
    phone,
    reference,
    amountKes,
    timeoutSeconds,
    maxAttempts,
    retryCooldownSeconds,
    msisdn = globalThis.GCC_PAYMENT_MSISDN,
    providerFactory = createSimulatedProvider,
    providerGate = globalThis.GCC_PAYMENT_PROVIDER,
    copy = globalThis.GCC_PAYMENT_CONFIG?.COPY || COPY,
    timers = globalThis
  }) {
    if (mode !== 'simulated') {
      throw new Error(copy.configuredError || 'Payments are not configured.');
    }
    const provider = providerGate.createPaymentProvider(mode, providerFactory());
    const phoneTools = msisdn;
    let initialPhone = phone;
    let attemptsUsed = 0;
    let session;
    let previousFocus;
    let isOpen = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'payment-backdrop';
    const dialog = document.createElement('section');
    dialog.className = 'payment-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'paymentDialogTitle');
    dialog.setAttribute('aria-describedby', 'paymentDialogWarning');
    dialog.tabIndex = -1;

    const header = document.createElement('div');
    header.className = 'payment-dialog-head';
    const title = document.createElement('h2');
    title.id = 'paymentDialogTitle';
    title.textContent = copy.dialogTitle;
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'payment-close';
    closeButton.textContent = '×';
    closeButton.setAttribute('aria-label', copy.close);
    header.append(title, closeButton);

    const testMode = document.createElement('p');
    testMode.className = 'payment-test-mode';
    testMode.textContent = copy.testMode;
    const warning = document.createElement('p');
    warning.className = 'payment-warning';
    warning.id = 'paymentDialogWarning';
    warning.textContent = copy.warning;
    const live = document.createElement('div');
    live.className = 'payment-content';
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    dialog.append(header, testMode, warning, live);
    backdrop.append(dialog);

    function addText(parent, tag, className, text) {
      const element = document.createElement(tag);
      if (className) element.className = className;
      element.textContent = text;
      parent.append(element);
      return element;
    }

    function addButton(parent, text, handler, className = 'payment-action') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.textContent = text;
      button.addEventListener('click', handler);
      parent.append(button);
      return button;
    }

    function renderConfirm() {
      addText(live, 'p', 'payment-intro', copy.confirmIntro);
      addText(live, 'p', 'payment-amount', `${copy.amount}: KSh ${amountKes}`);
      const numberRow = document.createElement('div');
      numberRow.className = 'payment-number-row';
      addText(numberRow, 'span', '', `${copy.phone}:`);
      const maskedPhone = addText(numberRow, 'strong', '', phoneTools.maskPhone(initialPhone));
      live.append(numberRow);
      const changeArea = document.createElement('div');
      changeArea.className = 'payment-change-number';
      changeArea.hidden = true;
      const input = document.createElement('input');
      input.type = 'tel';
      input.autocomplete = 'tel';
      input.inputMode = 'tel';
      input.setAttribute('aria-label', copy.changeNumberLabel);
      input.value = initialPhone;
      const error = addText(changeArea, 'p', 'payment-inline-error', '');
      const save = addButton(changeArea, copy.saveNumber, () => {
        const normalized = phoneTools.toDarajaMsisdn(input.value);
        if (!normalized) {
          error.textContent = copy.invalidPhone;
          input.setAttribute('aria-invalid', 'true');
          return;
        }
        initialPhone = input.value;
        maskedPhone.textContent = phoneTools.maskPhone(input.value);
        error.textContent = '';
        input.removeAttribute('aria-invalid');
        changeArea.hidden = true;
      }, 'payment-secondary');
      save.setAttribute('aria-label', copy.saveNumber);
      live.append(changeArea);
      addButton(numberRow, copy.changeNumber, () => {
        changeArea.hidden = false;
        input.focus();
      }, 'payment-link');
      addText(live, 'p', 'payment-request-copy', copy.requestLine);
      const errorText = addText(live, 'p', 'payment-inline-error', '');
      const send = addButton(live, copy.sendPrompt, async () => {
        const normalized = phoneTools.toDarajaMsisdn(initialPhone);
        if (!normalized) {
          errorText.textContent = copy.invalidPhone;
          return;
        }
        await session.send({ phone: normalized, amountKes, reference });
      });
      send.dataset.paymentSubmit = 'true';
    }

    function renderSending() {
      const spinner = document.createElement('span');
      spinner.className = 'payment-spinner';
      spinner.setAttribute('aria-hidden', 'true');
      live.append(spinner);
      addText(live, 'p', 'payment-centered-copy', copy.sending);
    }

    function renderWaiting(state) {
      addText(live, 'p', 'payment-centered-copy', copy.waiting);
      countdown = addText(live, 'p', 'payment-countdown', `${state.remainingSeconds}s`);
      const phoneCard = document.createElement('div');
      phoneCard.className = 'payment-mock-phone';
      addText(phoneCard, 'span', 'payment-simulated-tag', copy.testMode);
      addText(phoneCard, 'strong', '', copy.mockPrompt);
      live.append(phoneCard);

      const simulator = document.createElement('section');
      simulator.className = 'payment-simulator';
      addText(simulator, 'h3', '', copy.simulatorHeading);
      const outcomes = [
        ['success', copy.approve],
        ['cancelled', copy.cancel],
        ['wrongPin', copy.wrongPin],
        ['insufficientFunds', copy.insufficientFunds],
        ['timeout', copy.letItTimeOut],
        ['requestFailed', copy.failRequest]
      ];
      const buttons = document.createElement('div');
      buttons.className = 'payment-outcomes';
      outcomes.forEach(([key, label]) => {
        addButton(buttons, label, () => session.chooseOutcome(key), 'payment-test-button');
      });
      simulator.append(buttons);
      live.append(simulator);
    }

    function renderResult(state) {
      const outcome = OUTCOME_MAP[state.outcome] || OUTCOME_MAP.requestFailed;
      addText(live, 'h3', state.outcome === 'success' ? 'payment-success' : 'payment-failure', outcome.message);
      if (state.outcome === 'success') {
        addText(live, 'p', 'payment-receipt', `${copy.receipt}: ${state.receipt}`);
        addText(live, 'p', 'payment-simulated-copy', copy.simulatedNoMoney);
      } else {
        addText(live, 'p', 'payment-saved-copy', copy.applicationSaved);
        if (state.attempts >= maxAttempts) {
          addText(live, 'p', 'payment-later-copy', copy.tryLater);
        } else {
          retryButton = addButton(live, '', () => {
            const normalized = phoneTools.toDarajaMsisdn(initialPhone);
            if (normalized) session.send({ phone: normalized, amountKes, reference });
          });
          updateRetryButton(state);
        }
      }
    }

    let renderedPhase = null;
    let countdown;
    let retryButton;

    function updateRetryButton(state) {
      if (!retryButton) return;
      retryButton.textContent = state.cooldownSeconds
        ? `${copy.tryAgainCountdown} ${state.cooldownSeconds}s`
        : copy.tryAgain;
      retryButton.disabled = state.cooldownSeconds > 0;
    }

    function render(state) {
      if (!isOpen) return;
      if (state.phase === renderedPhase) {
        if (state.phase === 'waiting' && countdown) {
          countdown.textContent = `${state.remainingSeconds}s`;
        }
        if (state.phase === 'result') updateRetryButton(state);
        return;
      }
      renderedPhase = state.phase;
      live.replaceChildren();
      countdown = null;
      retryButton = null;
      closeButton.disabled = state.phase === 'sending';
      if (state.phase === 'confirm') renderConfirm();
      else if (state.phase === 'sending') renderSending();
      else if (state.phase === 'waiting') renderWaiting(state);
      else renderResult(state);
    }

    function onKeydown(event) {
      if (event.key === 'Escape') {
        if (session?.getState().phase !== 'sending') {
          event.preventDefault();
          close();
        } else {
          event.preventDefault();
        }
      }
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function close() {
      if (!isOpen || session?.getState().phase === 'sending') return;
      isOpen = false;
      session?.close();
      document.removeEventListener('keydown', onKeydown);
      backdrop.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
    }

    closeButton.addEventListener('click', close);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop && session?.getState().phase !== 'sending') close();
    });

    return {
      open() {
        if (isOpen) return;
        isOpen = true;
        renderedPhase = null;
        previousFocus = document.activeElement;
        session = createPaymentSession({
          provider,
          timeoutSeconds,
          maxAttempts,
          retryCooldownSeconds,
          initialAttempts: attemptsUsed,
          onAttempt: (count) => { attemptsUsed = count; },
          timers
        });
        session.subscribe(render);
        document.body.append(backdrop);
        document.addEventListener('keydown', onKeydown);
        render(session.getState());
        dialog.querySelector('button')?.focus();
      },
      close
    };
  }

  return {
    OUTCOME_MAP,
    createPaymentDialog,
    createPaymentSession,
    createSimulatedProvider
  };
});
