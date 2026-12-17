(() => {
  const $ = (id) => document.getElementById(id);
  const query = new URLSearchParams(window.location.search);
  const applicationId = query.get('application_id');
  const { getSupabaseConfig, formatAuthError } = window.GCC_AUTH_UTILS;
  let supabase;
  let application;
  let pollingPromise;

  function setMessage(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('bad', isError);
    element.classList.toggle('ok', !isError && Boolean(message));
  }

  function normalizePhone(value) {
    const msisdn = window.GCC_PAYMENT_MSISDN.toDarajaMsisdn(value);
    return msisdn ? `+${msisdn}` : null;
  }

  function setPhoneError(message) {
    const error = $('checkoutPhoneError');
    error.textContent = message;
    error.hidden = !message;
    $('checkoutPhone').setAttribute('aria-invalid', String(Boolean(message)));
  }

  function setPaymentState(status, receipt = '') {
    const closed = ['paid', 'pending'].includes(status);
    $('stkPanel').hidden = closed;
    $('tillPanel').hidden = closed;
    $('paymentPending').hidden = status !== 'pending';
    $('paymentSuccess').hidden = status !== 'paid';
    $('payNow').hidden = closed;

    if (status === 'paid') {
      $('successReceipt').textContent = receipt || 'No receipt reference returned';
      setMessage($('checkoutMessage'), 'Payment status: paid.');
      return;
    }

    setMessage($('checkoutMessage'), status === 'pending'
      ? 'Waiting for Safaricom to confirm the payment. Do not send another request.'
      : status === 'failed'
        ? 'The last payment attempt failed. You can try again.'
        : 'Payment is unpaid. Continue to checkout when ready.');
  }

  function showApplication(record) {
    application = record;
    $('checkoutFee').textContent = `KSh ${Number(record.payment_amount).toLocaleString('en-KE')}`;
    $('summaryReference').textContent = record.reference;
    $('summaryRole').textContent = record.role;
    $('summaryCountry').textContent = record.country;
    $('summaryName').textContent = record.applicant_name;
    $('summaryApplicantPhone').textContent = record.applicant_phone;
    $('checkoutPhone').value = record.payment_phone || record.applicant_phone || '';
    const closed = ['paid', 'pending'].includes(record.payment_status);
    $('checkoutPhone').disabled = closed;
    document.querySelectorAll('input[name="paymentMethod"]').forEach((input) => {
      input.disabled = closed;
    });
    setPaymentState(record.payment_status, record.mpesa_receipt);
  }

  function toggleMethod() {
    const method = document.querySelector('input[name="paymentMethod"]:checked')?.value;
    const closed = ['paid', 'pending'].includes(application?.payment_status);
    $('stkPanel').hidden = method !== 'stk' || closed;
    $('tillPanel').hidden = method !== 'till' || closed;
  }

  async function loadApplication(user) {
    if (!applicationId) throw new Error('The checkout link is missing its application reference.');
    const { data, error } = await supabase
      .from('applications')
      .select('id, reference, applicant_id, applicant_name, applicant_email, applicant_phone, role, country, payment_status, payment_amount, payment_phone, mpesa_receipt, paid_at')
      .eq('id', applicationId)
      .eq('applicant_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('This application could not be found for your account.');
    showApplication(data);
  }

  async function refreshPaymentStatus() {
    const { data, error } = await supabase
      .from('applications')
      .select('payment_status, payment_phone, mpesa_receipt, paid_at')
      .eq('id', application.id)
      .eq('applicant_id', application.applicant_id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('This application is no longer available for your account.');
    showApplication({ ...application, ...data });
  }

  async function pollPaymentStatus() {
    while (application?.payment_status === 'pending') {
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      await refreshPaymentStatus();
    }
  }

  function startPaymentPolling() {
    if (pollingPromise) return pollingPromise;
    pollingPromise = pollPaymentStatus()
      .catch((error) => {
        console.error('M-Pesa payment status polling failed:', error);
        $('checkoutError').textContent = `Could not refresh payment status: ${error.message}`;
        $('checkoutError').hidden = false;
        setMessage($('checkoutMessage'), 'Payment is still pending. Refresh this page to resume checking.', true);
      })
      .finally(() => {
        pollingPromise = null;
      });
    return pollingPromise;
  }

  async function startStkPush() {
    const phone = normalizePhone($('checkoutPhone').value);
    if (!phone) {
      setPhoneError('Enter a complete Kenyan mobile number: 10 digits starting 07/01, or 12 digits with 254/+254.');
      $('checkoutPhone').focus();
      return;
    }

    setPhoneError('');
    const button = $('payNow');
    button.disabled = true;
    $('checkoutError').hidden = true;
    $('paymentPending').hidden = false;
    $('pendingMessage').textContent = 'Sending a secure M-PESA payment request to your phone…';
    setMessage($('checkoutMessage'), 'Contacting Daraja Sandbox…');

    try {
      const { data, error } = await supabase.functions.invoke('mpesa-stk-push', {
        body: { application_id: application.id, phone },
      });
      if (error) throw error;
      if (!data?.CheckoutRequestID) {
        throw new Error('Daraja did not return a checkout request ID.');
      }

      application.payment_status = 'pending';
      application.payment_phone = phone;
      setPaymentState('pending');
      $('pendingMessage').textContent = `A payment request was sent to ${phone}. Complete it on your phone.`;
      startPaymentPolling();
    } catch (error) {
      try {
        await refreshPaymentStatus();
      } catch (refreshError) {
        console.error('Could not reload payment state after STK Push error:', refreshError);
      }
      $('paymentPending').hidden = application.payment_status !== 'pending';
      $('checkoutError').textContent = error.message || 'The payment request could not be started.';
      $('checkoutError').hidden = false;
      if (application.payment_status === 'pending') {
        $('pendingMessage').textContent = 'The request may still be processing. Do not retry until its status is confirmed.';
        setMessage($('checkoutMessage'), 'Payment is pending. Refresh this page to resume checking.', true);
        startPaymentPolling();
      } else {
        setMessage($('checkoutMessage'), `Could not send M-PESA request: ${error.message}`, true);
      }
    } finally {
      button.disabled = ['paid', 'pending'].includes(application.payment_status);
    }
  }

  async function initialize() {
    const config = await getSupabaseConfig();
    if (!window.supabase?.createClient || !config.url || !config.anonKey) {
      throw new Error('Supabase client or public configuration is unavailable.');
    }
    supabase = window.supabase.createClient(config.url, config.anonKey);
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      throw new Error('Sign in before opening checkout. Return to the applicant page and sign in first.');
    }
    await loadApplication(data.user);
    window.GCC_PAYMENT_MSISDN.attachPhoneInput($('checkoutPhone'), () => {
      if (normalizePhone($('checkoutPhone').value)) setPhoneError('');
      if ($('checkoutMessage').classList.contains('bad')) setMessage($('checkoutMessage'), '');
    });
    document.querySelectorAll('input[name="paymentMethod"]').forEach((input) => {
      input.addEventListener('change', toggleMethod);
    });
    $('payNow').addEventListener('click', startStkPush);
    if (application.payment_status === 'pending') startPaymentPolling();
  }

  initialize().catch((error) => {
    console.error('M-Pesa checkout initialization failed:', error);
    setMessage($('checkoutMessage'), error.message || formatAuthError(error), true);
    $('payNow').disabled = true;
    $('checkoutPhone').disabled = true;
  });
})();
