(() => {
  const $ = (id) => document.getElementById(id);
  const statuses = [
    'submitted',
    'under_review',
    'documents_verified',
    'interview_scheduled',
    'shortlisted',
    'rejected',
    'visa_processing',
    'approved',
    'withdrawn'
  ];
  const pageSize = 500;
  const {
    formatAuthError,
    getSupabaseConfig,
    isMissingAuthSession,
    validateAuthCredentials
  } = window.GCC_AUTH_UTILS;
  let supabase;
  let applications = [];
  let selectedApplicationId = null;
  let activeKpi = 'total';

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    }[char]));
  }

  function formatStatus(status) {
    return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function setMessage(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('bad', isError);
    element.classList.toggle('ok', !isError && Boolean(message));
  }

  function clearWorkspaceData() {
    applications = [];
    selectedApplicationId = null;
    $('applicationsTableBody').replaceChildren();
    $('applicationSnapshot').replaceChildren();
    $('applicationTimeline').replaceChildren();
    $('applicationDrawerBackdrop').hidden = true;
    $('kpiTotal').textContent = '0';
    $('kpiSubmitted').textContent = '0';
    $('kpiUnderReview').textContent = '0';
    $('kpiAdvanced').textContent = '0';
  }

  function showSignIn(message = '') {
    clearWorkspaceData();
    $('adminLoading').hidden = true;
    $('adminRestricted').hidden = true;
    $('adminWorkspace').hidden = true;
    $('adminSession').hidden = true;
    $('adminSignIn').hidden = false;
    setMessage($('adminAuthMessage'), message, Boolean(message));
  }

  function showRestricted(message) {
    clearWorkspaceData();
    $('adminLoading').hidden = true;
    $('adminSignIn').hidden = true;
    $('adminWorkspace').hidden = true;
    $('adminSession').hidden = true;
    $('adminRestrictedMessage').textContent = message;
    $('adminRestricted').hidden = false;
  }

  function showWorkspace(user) {
    $('adminLoading').hidden = true;
    $('adminSignIn').hidden = true;
    $('adminRestricted').hidden = true;
    $('adminWorkspace').hidden = false;
    $('adminSession').hidden = false;
    $('adminEmail').textContent = user.email || 'Signed-in administrator';
  }

  async function getVerifiedUser() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      if (isMissingAuthSession(sessionError)) return null;
      throw new Error(formatAuthError(sessionError));
    }
    if (!sessionData.session) return null;

    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isMissingAuthSession(error)) return null;
      throw new Error(formatAuthError(error));
    }
    return data.user || null;
  }

  async function isAdmin(user) {
    const { data, error } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'admin')
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async function requireAdmin() {
    const user = await getVerifiedUser();
    if (!user) {
      showSignIn('Your session has expired. Sign in to continue.');
      throw new Error('Sign in before continuing.');
    }
    let authorized;
    try {
      authorized = await isAdmin(user);
    } catch (error) {
      showRestricted(`Could not verify administrator access: ${error.message}`);
      throw error;
    }
    if (!authorized) {
      showRestricted('Your account is not authorized to access this workspace.');
      throw new Error('Administrator access is required.');
    }
    $('adminEmail').textContent = user.email || 'Signed-in administrator';
    return user;
  }

  async function checkAccess() {
    const user = await getVerifiedUser();
    if (!user) {
      showSignIn();
      return;
    }
    if (!(await isAdmin(user))) {
      showRestricted('Your account is not authorized to access this workspace.');
      return;
    }
    showWorkspace(user);
    await loadApplications(false);
  }

  async function fetchAllApplications() {
    const allApplications = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('applications')
        .select('id, reference, applicant_id, applicant_name, applicant_email, applicant_phone, sector, role, country, experience_years, cv_data, cv_object_path, cv_original_name, payment_status, payment_amount, payment_phone, mpesa_receipt, paid_at, status, submitted_at, application_status_history(status, note, changed_at, changed_by)')
        .order('submitted_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      allApplications.push(...data);
      if (data.length < pageSize) return allApplications;
    }
  }

  async function loadApplications(recheckAccess = true) {
    try {
      if (recheckAccess) await requireAdmin();
      setMessage($('workspaceMessage'), 'Loading applications...');
      $('applicationsEmpty').hidden = true;
      applications = await fetchAllApplications();
      renderKpis();
      renderApplications();
      setMessage($('workspaceMessage'), `${applications.length} applications loaded.`);
      return true;
    } catch (error) {
      setMessage($('workspaceMessage'), `Could not load applications: ${error.message}`, true);
      return false;
    }
  }

  function renderKpis() {
    $('kpiTotal').textContent = String(applications.length);
    $('kpiSubmitted').textContent = String(applications.filter((application) => application.status === 'submitted').length);
    $('kpiUnderReview').textContent = String(applications.filter((application) => application.status === 'under_review').length);
    $('kpiAdvanced').textContent = String(applications.filter((application) => (
      application.status === 'shortlisted' || application.status === 'approved'
    )).length);
  }

  function matchesKpi(application) {
    if (activeKpi === 'submitted') return application.status === 'submitted';
    if (activeKpi === 'under_review') return application.status === 'under_review';
    if (activeKpi === 'shortlisted_approved') {
      return application.status === 'shortlisted' || application.status === 'approved';
    }
    return true;
  }

  function renderApplications() {
    const query = $('applicationSearch').value.trim().toLocaleLowerCase();
    const sector = $('sectorFilter').value;
    const status = $('statusFilter').value;
    const filteredApplications = applications.filter((application) => {
      if (!matchesKpi(application)) return false;
      if (sector && application.sector !== sector) return false;
      if (status && application.status !== status) return false;
      if (!query) return true;
      return [application.applicant_name, application.applicant_email, application.reference]
        .some((value) => String(value ?? '').toLocaleLowerCase().includes(query));
    });

    $('applicationsTableBody').innerHTML = filteredApplications.map((application) => `
      <tr>
        <td><strong>${escapeHtml(application.reference)}</strong></td>
        <td>${escapeHtml(application.applicant_name)}</td>
        <td><a href="mailto:${escapeHtml(application.applicant_email)}">${escapeHtml(application.applicant_email)}</a><span>${escapeHtml(application.applicant_phone)}</span></td>
        <td>${escapeHtml(formatStatus(application.sector))}</td>
        <td>${escapeHtml(application.role)}<span>${escapeHtml(application.country)}</span></td>
        <td>${escapeHtml(application.experience_years)} years</td>
        <td><span class="status-badge status-${escapeHtml(application.status)}">${escapeHtml(formatStatus(application.status))}</span></td>
        <td>${renderPaymentBadge(application)}</td>
        <td>${escapeHtml(new Date(application.submitted_at).toLocaleString())}</td>
        <td><button class="table-action" type="button" data-open-application="${escapeHtml(application.id)}">View / Manage</button></td>
      </tr>`).join('');
    $('applicationsEmpty').hidden = filteredApplications.length > 0;
  }

  function isLiveVerifiedPayment(application) {
    return application.payment_status === 'paid'
      && Boolean(application.mpesa_receipt)
      && !application.mpesa_receipt.startsWith('SIM-');
  }

  function renderPaymentBadge(application) {
    if (application.payment_status === 'paid') {
      const simulated = application.mpesa_receipt?.startsWith('SIM-');
      return `<span class="payment-badge ${simulated ? 'payment-simulated' : 'payment-paid'}">${simulated ? 'Paid · Simulated' : 'Paid'}</span>
        ${application.mpesa_receipt ? `<small class="payment-receipt">${escapeHtml(application.mpesa_receipt)}</small>` : ''}`;
    }
    const status = application.payment_status || 'unpaid';
    const label = status === 'pending' ? 'Payment Pending' : status === 'failed' ? 'Payment Failed' : 'Unpaid';
    return `<span class="payment-badge payment-unpaid">${label}</span>`;
  }

  function renderTimeline(history = []) {
    if (!history.length) return '<p class="empty-state">No status updates yet.</p>';
    return `<ol class="timeline">${history
      .slice()
      .sort((a, b) => new Date(a.changed_at) - new Date(b.changed_at))
      .map((item) => `
        <li>
          <span class="dot" aria-hidden="true"></span>
          <div>
            <strong>${escapeHtml(formatStatus(item.status))}</strong>
            <span>${escapeHtml(new Date(item.changed_at).toLocaleString())}</span>
            ${item.note ? `<span>${escapeHtml(item.note)}</span>` : ''}
            ${item.changed_by ? `<span>Updated by ${escapeHtml(item.changed_by)}</span>` : ''}
          </div>
        </li>`).join('')}</ol>`;
  }

  function renderApplicationDetails(application) {
    selectedApplicationId = application.id;
    $('drawerHeading').textContent = application.reference;
    $('drawerStatus').value = application.status;
    $('applicationSnapshot').innerHTML = [
      ['Applicant Name', application.applicant_name],
      ['Email', application.applicant_email],
      ['Phone', application.applicant_phone],
      ['Sector', formatStatus(application.sector)],
      ['Role', application.role],
      ['Country', application.country],
      ['Experience', `${application.experience_years} years`],
      ['Reference Code', application.reference],
      ['Current Status', formatStatus(application.status)],
      ['Submitted Date', new Date(application.submitted_at).toLocaleString()],
      ['Payment', application.payment_status === 'paid'
        ? application.mpesa_receipt?.startsWith('SIM-') ? 'Paid · SIMULATED (not Daraja verified)' : 'Paid'
        : formatStatus(application.payment_status || 'unpaid')],
      ['Payment Amount', `KSh ${Number(application.payment_amount || 0).toLocaleString('en-KE')}`],
      ['Payment Phone', application.payment_phone || 'Not provided'],
      ['M-Pesa Receipt', application.mpesa_receipt || 'Not paid'],
      ['Paid At', application.paid_at ? new Date(application.paid_at).toLocaleString() : '—'],
      ['CV Type', window.GCC_CV_DATA.hasCvData(application.cv_data)
        ? 'Generated digital CV'
        : application.cv_object_path ? application.cv_original_name || 'Uploaded CV' : 'Not provided']
    ].map(([label, value]) => `
      <div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
    $('applicationTimeline').innerHTML = renderTimeline(application.application_status_history || []);
    $('viewGeneratedCv').hidden = !window.GCC_CV_DATA.hasCvData(application.cv_data);
    $('downloadUploadedCv').hidden = !application.cv_object_path;
    $('downloadUploadedCv').disabled = !application.cv_object_path;
    const verified = isLiveVerifiedPayment(application);
    $('drawerStatus').disabled = !verified;
    $('saveApplicationStatus').disabled = !verified;
    $('paymentProcessingNotice').hidden = verified;
    $('paymentProcessingNotice').textContent = application.payment_status === 'paid'
      ? 'This simulated payment is not Daraja-verified. Application processing stays locked until a live verified payment is recorded.'
      : 'Application processing is locked until a live M-Pesa payment is verified.';
    setMessage($('drawerMessage'), '');
  }

  function openApplicationDrawer(applicationId) {
    const application = applications.find((item) => item.id === applicationId);
    if (!application) return;
    renderApplicationDetails(application);
    $('applicationDrawerBackdrop').hidden = false;
    $('closeApplicationDrawer').focus();
  }

  async function downloadCv() {
    const application = applications.find((item) => item.id === selectedApplicationId);
    if (!application?.cv_object_path) {
      setMessage($('drawerMessage'), 'No CV is available for this application.', true);
      return;
    }
    const button = $('downloadUploadedCv');
    button.disabled = true;
    setMessage($('drawerMessage'), 'Preparing secure CV download...');
    try {
      await requireAdmin();
      const { data, error } = await supabase.storage
        .from('cvs')
        .createSignedUrl(application.cv_object_path, 300, {
          download: application.cv_original_name || true
        });
      if (error) throw error;
      window.location.assign(data.signedUrl);
      setMessage($('drawerMessage'), 'Your secure download is ready.');
    } catch (error) {
      setMessage($('drawerMessage'), `Could not download CV: ${error.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  async function viewGeneratedCv() {
    const application = applications.find((item) => item.id === selectedApplicationId);
    if (!application || !window.GCC_CV_DATA.hasCvData(application.cv_data)) {
      setMessage($('drawerMessage'), 'No generated CV is available for this application.', true);
      return;
    }
    const button = $('viewGeneratedCv');
    button.disabled = true;
    try {
      await requireAdmin();
      window.GCC_CV_PREVIEW.open({
        applicant: {
          name: application.applicant_name,
          role: application.role,
          country: application.country,
          email: application.applicant_email,
          phone: application.applicant_phone,
          experienceYears: application.experience_years
        },
        cvData: application.cv_data
      });
      setMessage($('drawerMessage'), '');
    } catch (error) {
      setMessage($('drawerMessage'), `Could not open generated CV: ${error.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  async function updateStatus() {
    const application = applications.find((item) => item.id === selectedApplicationId);
    const newStatus = $('drawerStatus').value;
    if (!application) return;
    if (!isLiveVerifiedPayment(application)) {
      setMessage($('drawerMessage'), 'Only applications with a live, verified M-Pesa receipt can be processed.', true);
      return;
    }
    if (!statuses.includes(newStatus)) {
      setMessage($('drawerMessage'), 'Choose a valid application status.', true);
      return;
    }
    if (newStatus === application.status) {
      setMessage($('drawerMessage'), 'The application already has this status.');
      return;
    }

    const button = $('saveApplicationStatus');
    button.disabled = true;
    let statusUpdated = false;
    let auditVerified = false;
    try {
      const user = await requireAdmin();
      const { error: updateError } = await supabase
        .from('applications')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', application.id)
        .select('id, status')
        .single();
      if (updateError) throw updateError;
      statusUpdated = true;

      const { data: history, error: historyError } = await supabase
        .from('application_status_history')
        .select('status, changed_by')
        .eq('application_id', application.id)
        .order('changed_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (historyError) throw historyError;
      if (history?.status !== newStatus || history.changed_by !== user.id) {
        throw new Error('The latest audit record does not show this admin as the status-change actor.');
      }
      auditVerified = true;
      const refreshedSuccessfully = await loadApplications();
      if (!refreshedSuccessfully) throw new Error('The application list could not be refreshed.');
      const refreshed = applications.find((item) => item.id === application.id);
      if (refreshed) renderApplicationDetails(refreshed);
      setMessage($('drawerMessage'), 'Status updated and recorded in the audit history.');
    } catch (error) {
      if (statusUpdated) {
        await loadApplications();
        const refreshed = applications.find((item) => item.id === application.id);
        if (refreshed) renderApplicationDetails(refreshed);
        const detail = auditVerified ? 'The status was updated, but the application list could not be refreshed.' : 'The status was updated, but its audit record could not be verified.';
        setMessage($('drawerMessage'), `${detail} ${error.message}`, true);
      } else {
        setMessage($('drawerMessage'), `Could not update status: ${error.message}`, true);
      }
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

    $('adminSignInForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const email = form.elements.email.value.trim();
      const password = form.elements.password.value;
      const message = $('adminAuthMessage');
      const submit = form.querySelector('[type="submit"]');
      const validationMessage = validateAuthCredentials(email, password, false);
      if (validationMessage) {
        setMessage(message, validationMessage, true);
        return;
      }
      submit.disabled = true;
      setMessage(message, '');
      try {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data.session || !data.user) throw new Error('No active sign-in session was returned.');
        await checkAccess();
      } catch (error) {
        setMessage(message, formatAuthError(error), true);
      } finally {
        submit.disabled = false;
      }
    });

    $('adminSignOut').addEventListener('click', async () => {
      const button = $('adminSignOut');
      button.disabled = true;
      try {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
        showSignIn('You have signed out.');
      } catch (error) {
        setMessage($('workspaceMessage'), `Could not sign out: ${error.message}`, true);
      } finally {
        button.disabled = false;
      }
    });
    $('refreshApplications').addEventListener('click', () => loadApplications());
    $('applicationSearch').addEventListener('input', renderApplications);
    $('sectorFilter').addEventListener('change', renderApplications);
    $('statusFilter').addEventListener('change', renderApplications);
    document.querySelectorAll('.admin-kpi').forEach((button) => {
      button.addEventListener('click', () => {
        activeKpi = button.dataset.kpi;
        document.querySelectorAll('.admin-kpi').forEach((card) => {
          const active = card === button;
          card.classList.toggle('is-active', active);
          card.setAttribute('aria-pressed', String(active));
        });
        renderApplications();
      });
    });
    $('applicationsTableBody').addEventListener('click', (event) => {
      const button = event.target.closest('[data-open-application]');
      if (button) openApplicationDrawer(button.dataset.openApplication);
    });
    $('closeApplicationDrawer').addEventListener('click', () => {
      $('applicationDrawerBackdrop').hidden = true;
    });
    $('applicationDrawerBackdrop').addEventListener('click', (event) => {
      if (event.target === $('applicationDrawerBackdrop')) $('applicationDrawerBackdrop').hidden = true;
    });
    $('viewGeneratedCv').addEventListener('click', viewGeneratedCv);
    $('downloadUploadedCv').addEventListener('click', downloadCv);
    $('saveApplicationStatus').addEventListener('click', updateStatus);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') $('applicationDrawerBackdrop').hidden = true;
    });
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearWorkspaceData();
        showSignIn();
      }
    });
    await checkAccess();
  }

  initialize().catch((error) => {
    console.error('Admin workspace initialization failed:', error);
    showRestricted(`The workspace could not verify access: ${error.message}`);
  });
})();
