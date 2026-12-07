const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePaymentsMode } = require('../payment-config');
const {
  maskPhone,
  sanitizePhoneInput,
  toDarajaMsisdn
} = require('../payment-msisdn');
const { createPaymentProvider } = require('../payment-provider');
const {
  OUTCOME_MAP,
  createPaymentDialog,
  createPaymentSession,
  createSimulatedProvider
} = require('../payment-sim');

class FakeTimers {
  constructor() {
    this.nextId = 1;
    this.intervals = new Map();
  }

  setInterval(callback, delay) {
    const id = this.nextId++;
    this.intervals.set(id, { callback, delay, elapsed: 0 });
    return id;
  }

  clearInterval(id) {
    this.intervals.delete(id);
  }

  async tick(milliseconds) {
    for (let elapsed = 0; elapsed < milliseconds; elapsed += 1000) {
      for (const [id, interval] of [...this.intervals]) {
        interval.elapsed += 1000;
        if (interval.elapsed >= interval.delay && this.intervals.has(id)) {
          interval.elapsed = 0;
          interval.callback();
        }
      }
      await Promise.resolve();
    }
    await Promise.resolve();
  }
}

function createSession({ timeoutSeconds = 6, maxAttempts = 3, retryCooldownSeconds = 4 } = {}) {
  const timers = new FakeTimers();
  const provider = createSimulatedProvider();
  const session = createPaymentSession({
    provider,
    timeoutSeconds,
    maxAttempts,
    retryCooldownSeconds,
    pollIntervalSeconds: 3,
    timers
  });
  return { provider, session, timers };
}

async function submitAndChoose(key) {
  const context = createSession();
  let state = context.session.getState();
  context.session.subscribe((next) => { state = next; });
  assert.equal(await context.session.send({
    phone: '254712345678',
    amountKes: 500,
    reference: 'GCC-TEST'
  }), true);
  if (key === 'timeout') {
    await context.timers.tick(6000);
  } else {
    assert.equal(await context.session.chooseOutcome(key), true);
  }
  return { ...context, state };
}

test('Kenyan mobile numbers are converted to and masked as Daraja MSISDNs', () => {
  assert.equal(toDarajaMsisdn('0712345678'), '254712345678');
  assert.equal(toDarajaMsisdn('+254712345678'), '254712345678');
  assert.equal(toDarajaMsisdn('254712345678'), '254712345678');
  assert.equal(toDarajaMsisdn('0112345678'), '254112345678');
  assert.equal(toDarajaMsisdn('0712 345-678'), '254712345678');
  assert.equal(toDarajaMsisdn('12345'), null);
  assert.equal(maskPhone('0712345678'), '07•• ••• 678');
  assert.equal(maskPhone('invalid'), '');
});

test('phone input sanitization enforces local, Kenyan international, and E.164 caps', () => {
  assert.equal(sanitizePhoneInput('abc071234567890'), '0712345678');
  assert.equal(sanitizePhoneInput('+254 (712) 345-67899'), '+254712345678');
  assert.equal(sanitizePhoneInput('254712345678999'), '254712345678');
  assert.equal(sanitizePhoneInput('+44 (20) 1234-567890123'), '+442012345678901');
  assert.equal(sanitizePhoneInput('0712345678'), '0712345678');
  assert.equal(toDarajaMsisdn(sanitizePhoneInput('071234567')), null);
});

test('each simulated outcome reaches its matching result, with test receipts only', async () => {
  for (const key of Object.keys(OUTCOME_MAP)) {
    const { state } = await submitAndChoose(key);
    assert.equal(state.phase, 'result');
    assert.equal(state.outcome, key);
    if (key === 'success') assert.match(state.receipt, /^TEST[A-Z0-9]+$/);
    else assert.equal(state.receipt, '');
  }
});

test('retries are blocked during cooldown and stop at the attempt limit', async () => {
  const { session, timers } = createSession({ retryCooldownSeconds: 4 });
  const request = { phone: '254712345678', amountKes: 500, reference: 'GCC-TEST' };

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    assert.equal(await session.send(request), true);
    await session.chooseOutcome('cancelled');
    assert.equal(session.getState().attempts, attempt);
    if (attempt < 3) {
      assert.equal(session.getState().cooldownSeconds, 4);
      assert.equal(await session.send(request), false);
      await timers.tick(4000);
    }
  }

  assert.equal(session.getState().cooldownSeconds, 0);
  assert.equal(await session.send(request), false);
  assert.equal(session.getState().attempts, 3);
});

test('closing a pending payment session clears its timers', async () => {
  const { session, timers } = createSession();
  await session.send({ phone: '254712345678', amountKes: 500, reference: 'GCC-TEST' });
  assert.equal(timers.intervals.size, 1);
  session.close();
  assert.equal(timers.intervals.size, 0);
  await timers.tick(6000);
  assert.equal(session.getState().phase, 'waiting');
});

test('payment opt-in is remembered for the tab, and stays off by default', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value)
  };
  assert.equal(resolvePaymentsMode({ storage }), 'off');
  assert.equal(resolvePaymentsMode({ search: '?payments=simulated', storage }), 'simulated');
  assert.equal(resolvePaymentsMode({ storage }), 'simulated');
  assert.equal(resolvePaymentsMode({ configuredMode: 'sandbox', storage }), 'sandbox');
  assert.equal(resolvePaymentsMode({ configuredMode: 'live', storage }), 'live');
});

test('the simulator refuses off, sandbox, and live modes', () => {
  assert.throws(() => createPaymentProvider('off', createSimulatedProvider()), /Payments are not configured/);
  assert.throws(() => createPaymentProvider('sandbox', createSimulatedProvider()), /Payments are not configured/);
  assert.throws(() => createPaymentProvider('live', createSimulatedProvider()), /Payments are not configured/);
  assert.throws(() => createPaymentDialog({ mode: 'off' }), /Payments are not configured/);
});
