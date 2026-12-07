(function (root, factory) {
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_PAYMENT_PROVIDER = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  function createPaymentProvider(mode, simulatedProvider) {
    if (mode !== 'simulated') {
      throw new Error(root.GCC_PAYMENT_CONFIG?.COPY?.configuredError || 'Payments are not configured.');
    }
    if (!simulatedProvider
      || typeof simulatedProvider.initiate !== 'function'
      || typeof simulatedProvider.getStatus !== 'function') {
      throw new TypeError('A payment provider must implement initiate and getStatus.');
    }
    return simulatedProvider;
  }

  return { createPaymentProvider };
});
