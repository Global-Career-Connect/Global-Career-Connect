(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_PAYMENT_MSISDN = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function fallbackNormalisePhone(input) {
    const compact = String(input ?? '').replace(/[\s\-()]/g, '');
    const match = compact.match(/^(?:\+?254|0)([71]\d{8})$/);
    return match ? `+254${match[1]}` : null;
  }

  function toDarajaMsisdn(input) {
    const normalise = globalThis.GCC_NORMALISE_PHONE || fallbackNormalisePhone;
    const normalised = normalise(String(input ?? ''));
    return normalised ? normalised.replace(/\D/g, '') : null;
  }

  function maskPhone(input) {
    const msisdn = toDarajaMsisdn(input);
    if (!msisdn) return '';
    const local = `0${msisdn.slice(3)}`;
    return `${local.slice(0, 2)}•• ••• ${local.slice(-3)}`;
  }

  function sanitizePhoneInput(value) {
    const raw = String(value ?? '');
    const hasLeadingPlus = raw.trimStart().startsWith('+');
    let digits = raw.replace(/\D/g, '');

    if (hasLeadingPlus) {
      digits = digits.slice(0, digits.startsWith('254') ? 12 : 15);
      return `+${digits}`;
    }
    if (digits.startsWith('0')) return digits.slice(0, 10);
    if (digits.startsWith('254')) return digits.slice(0, 12);
    return digits.slice(0, 16);
  }

  function attachPhoneInput(input, onInput = () => {}) {
    input.type = 'tel';
    input.inputMode = 'tel';
    input.maxLength = 16;
    input.addEventListener('input', () => {
      const sanitized = sanitizePhoneInput(input.value);
      if (input.value !== sanitized) {
        const cursor = input.selectionStart;
        input.value = sanitized;
        if (cursor !== null) {
          const nextCursor = Math.min(cursor, sanitized.length);
          input.setSelectionRange(nextCursor, nextCursor);
        }
      }
      onInput(sanitized);
    });
  }

  return { attachPhoneInput, maskPhone, sanitizePhoneInput, toDarajaMsisdn };
});
