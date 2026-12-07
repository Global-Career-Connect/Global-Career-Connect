(() => {
  const $ = (id) => document.getElementById(id);
  const query = new URLSearchParams(window.location.search);
  const applicationId = query.get('application_id');
  const { getSupabaseConfig, formatAuthError } = window.GCC_AUTH_UTILS;
  let supabase;
  let application;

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
    $('simulatedPrompt').hidden = true;
    $('paymentSuccess').hidden = status !== 'paid';
    $('payNow').hidden = closed;
    if (status === 'paid') {
      $('successReceipt').textContent = receipt || 'No receipt reference returned';
      setMessage($('checkoutMessage'), 'Payment status: paid (simulated only).');
    } else {
      setMessage($('checkoutMessage'), status === 'pending'
        ? 'A payment request is already being processed.'
        : status === 'failed'
          ? 'The last payment attempt failed. You can try again.'
          : 'Payment is unpaid. Continue to the simulated checkout when ready.');
    }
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

  async function confirmSimulatedPayment() {
    const phone = normalizePhone($('checkoutPhone').value);
    if (!phone) {
      setPhoneError('Enter a complete Kenyan mobile number: 10 digits starting 07/01, or 12 digits with 254/+254.');
      $('checkoutPhone').focus();
      return;
    }
    setPhoneError('');
    const button = $('confirmSimulatedPayment');
    button.disabled = true;
    $('checkoutError').hidden = true;
    setMessage($('checkoutError'), 'Recording simulated payment…');
    $('checkoutError').hidden = false;
    try {
      const { data, error } = await supabase.rpc('confirm_simulated_application_payment', {
        p_application_id: application.id,
        p_phone: phone
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.payment_status !== 'paid' || !result.mpesa_receipt) {
        throw new Error('The database did not confirm the simulated payment.');
      }
      application.payment_status = result.payment_status;
      application.mpesa_receipt = result.mpesa_receipt;
      application.payment_phone = phone;
      application.paid_at = result.paid_at;
      $('simulatedPrompt').hidden = true;
      setPaymentState(application.payment_status, application.mpesa_receipt);
    } catch (error) {
      setMessage($('checkoutError'), `Could not record simulated payment: ${error.message}`, true);
      $('checkoutError').hidden = false;
    } finally {
      button.disabled = false;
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
    $('payNow').addEventListener('click', () => {
      const phone = normalizePhone($('checkoutPhone').value);
      if (!phone) {
        setPhoneError('Enter a complete Kenyan mobile number: 10 digits starting 07/01, or 12 digits with 254/+254.');
        $('checkoutPhone').focus();
        return;
      }
      setPhoneError('');
      $('checkoutPhone').value = phone;
      $('promptMessage').textContent = `Test STK Push prepared for ${phone}. No real M-PESA prompt was sent.`;
      $('simulatedPrompt').hidden = false;
      $('checkoutError').hidden = true;
      setMessage($('checkoutMessage'), '');
    });
    $('confirmSimulatedPayment').addEventListener('click', confirmSimulatedPayment);
    $('cancelSimulatedPayment').addEventListener('click', () => {
      $('simulatedPrompt').hidden = true;
      setMessage($('checkoutMessage'), 'No payment was recorded.');
    });
  }

  initialize().catch((error) => {
    console.error('M-Pesa checkout initialization failed:', error);
    setMessage($('checkoutMessage'), error.message || formatAuthError(error), true);
    $('payNow').disabled = true;
    $('checkoutPhone').disabled = true;
  });
})();
