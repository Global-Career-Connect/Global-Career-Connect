(() => {
  const $ = (id) => document.getElementById(id);
  const sectors = window.GCC_SECTORS;
  const countries = ['Dubai', 'Qatar', 'USA', 'Canada', 'United Kingdom'];
  const applicantViewOverride = new URLSearchParams(window.location.search).get('view') === 'applicant';
  const modal = $('modalBackdrop');
  const modalBody = $('modalBody');
  const modalTitle = $('modalTitle');
  const formMessage = $('formMsg');
  const {
    formatAuthError,
    getSupabaseConfig,
    isMissingAuthSession,
    isValidApplicantName,
    validateAuthCredentials
  } = window.GCC_AUTH_UTILS;
  let supabase;
  let sessionUser = null;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    }[char]));
  }

  function setMessage(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('bad', isError);
    element.classList.toggle('ok', !isError && Boolean(message));
  }

  async function getVerifiedUser() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      if (isMissingAuthSession(sessionError)) {
        throw Object.assign(new Error('Sign in before continuing.'), { code: 'AUTH_REQUIRED' });
      }
      throw new Error(formatAuthError(sessionError));
    }
    if (!sessionData.session) {
      throw Object.assign(new Error('Sign in before continuing.'), { code: 'AUTH_REQUIRED' });
    }

    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isMissingAuthSession(error)) {
        throw Object.assign(new Error('Sign in before continuing.'), { code: 'AUTH_REQUIRED' });
      }
      throw new Error(formatAuthError(error));
    }
    if (!data.user) {
      throw Object.assign(new Error('Sign in before continuing.'), { code: 'AUTH_REQUIRED' });
    }
    return data.user;
  }

  function updateAccountUi(user) {
    const status = $('accountStatus');
    status.textContent = user?.email ? `Signed in: ${user.email}` : '';
    const label = user?.email ? `Signed in as ${user.email}. Open applicant dashboard` : 'Candidate portal sign in';
    $('accountBtn').setAttribute('aria-label', label);
    $('accountBtn').title = label;
  }

  async function openAuthModal() {
    if (sessionUser) {
      try {
        await getVerifiedUser();
        await openApplicantDashboard();
        return;
      } catch (error) {
        if (error.code !== 'AUTH_REQUIRED') {
          setMessage($('applicantDashboardMessage'), error.message, true);
          $('applicantDashboard').hidden = false;
          return;
        }
        sessionUser = null;
        updateAccountUi(null);
      }
    }
    renderAuthForm('sign-in');
    modal.hidden = false;
  }

  function renderAuthForm(mode, message = '') {
    const signingUp = mode === 'sign-up';
    modalTitle.textContent = signingUp ? 'Create your applicant account' : 'Sign in to your account';
    modalBody.innerHTML = `
      <form class="auth-form" id="authForm">
        <label>Email address
          <input type="email" name="email" autocomplete="email" required>
        </label>
        <label>Password
          <input type="password" name="password" autocomplete="${signingUp ? 'new-password' : 'current-password'}" minlength="8" required>
        </label>
        <p class="auth-message" id="authMessage" role="status">${escapeHtml(message)}</p>
        <button class="btn-submit" type="submit">${signingUp ? 'Create Account' : 'Sign In'}</button>
        <button class="auth-switch" id="authSwitch" type="button">
          ${signingUp ? 'Already have an account? Sign in' : 'New applicant? Create an account'}
        </button>
      </form>`;

    $('authSwitch').addEventListener('click', () => renderAuthForm(signingUp ? 'sign-in' : 'sign-up'));
    $('authForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = event.currentTarget.elements.email.value.trim();
      const password = event.currentTarget.elements.password.value;
      const message = $('authMessage');
      const submit = event.currentTarget.querySelector('[type="submit"]');
      const validationMessage = validateAuthCredentials(email, password, signingUp);
      if (validationMessage) {
        message.textContent = validationMessage;
        if (!/email/i.test(validationMessage)) {
          event.currentTarget.elements.password.focus();
          return;
        }
        event.currentTarget.elements.email.focus();
        return;
      }
      submit.disabled = true;
      message.textContent = '';
      try {
        const result = signingUp
        ? await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + window.location.pathname
          }
        })
          : await supabase.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        if (signingUp && !result.data.session) {
          renderAuthForm('sign-in', `Your account was created. Check ${email} for the confirmation email, then sign in.`);
          return;
        }
        if (!result.data.session || !result.data.user) {
          throw new Error('Authentication succeeded but no active session was returned. Try signing in again.');
        }
        sessionUser = result.data.user;
        updateAccountUi(sessionUser);
        modal.hidden = true;
        await openApplicantDashboard();
      } catch (error) {
        message.textContent = formatAuthError(error);
      } finally {
        submit.disabled = false;
      }
    });
  }

  function formatStatus(status) {
    return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function renderTimeline(history = []) {
    if (!history.length) return '<p class="empty-state">No status updates yet.</p>';
    return `<ol class="timeline">${history
      .slice()
      .sort((a, b) => new Date(a.changed_at) - new Date(b.changed_at))
      .map((item) => `
        <li>
          <span class="dot" aria-hidden="true"></span>
          <div><strong>${escapeHtml(formatStatus(item.status))}</strong>
          <span>${escapeHtml(new Date(item.changed_at).toLocaleString())}</span>
          ${item.note ? `<span>${escapeHtml(item.note)}</span>` : ''}</div>
        </li>`).join('')}</ol>`;
  }

  function renderApplicantCard(application, cvUrl) {
    return `<article class="application-card">
      <div class="application-card-head">
        <div><strong>${escapeHtml(application.reference)}</strong>
          <span>${escapeHtml(application.role)} · ${escapeHtml(application.country)}</span></div>
        <span class="status-pill">${escapeHtml(formatStatus(application.status))}</span>
      </div>
      <p class="application-date">Submitted ${escapeHtml(new Date(application.submitted_at).toLocaleString())}</p>
      ${cvUrl ? `<a class="cv-link" href="${escapeHtml(cvUrl)}" target="_blank" rel="noopener">View my CV</a>` : ''}
      ${renderTimeline(application.application_status_history || [])}
    </article>`;
  }

  async function signedCvUrl(objectPath, download) {
    const options = download ? { download } : undefined;
    const { data, error } = await supabase.storage
      .from('cvs')
      .createSignedUrl(objectPath, 300, options);
    if (error) {
      console.error('Unable to create a signed CV URL:', error);
      return '';
    }
    return data.signedUrl;
  }

  async function isAdmin(user) {
    const { data: role, error: roleError } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'admin')
      .maybeSingle();
    if (roleError) throw roleError;
    return Boolean(role);
  }

  async function openApplicantDashboard() {
    try {
      const user = await getVerifiedUser();
      if (!user.email) throw new Error('Your account needs a verified email address.');
      sessionUser = user;
      let roleCheckError = '';
      if (!applicantViewOverride) {
        try {
          if (await isAdmin(user)) {
            window.location.replace('./admin.html');
            return;
          }
        } catch (error) {
          roleCheckError = `Could not verify admin access: ${error.message}`;
        }
      }
      $('applicantApplications').replaceChildren();
      $('applicantDashboard').hidden = false;
      $('applicantDashboard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      await loadApplicantApplications(user);
      if (roleCheckError) setMessage($('applicantDashboardMessage'), roleCheckError, true);
    } catch (error) {
      setMessage($('applicantDashboardMessage'), error.message, true);
      $('applicantDashboard').hidden = false;
    }
  }

  async function loadApplicantApplications(user) {
    const container = $('applicantApplications');
    const message = $('applicantDashboardMessage');
    container.replaceChildren();
    setMessage(message, 'Loading your applications...');
    const { data, error } = await supabase
      .from('applications')
      .select('id, reference, submitted_at, country, role, status, cv_object_path, application_status_history(status, note, changed_at)')
      .eq('applicant_id', user.id)
      .order('submitted_at', { ascending: false });
    if (error) {
      setMessage(message, `Could not load applications: ${error.message}`, true);
      return;
    }
    if (!data.length) {
      setMessage(message, 'You have not submitted any applications yet.');
      return;
    }
    setMessage(message, '');
    const cards = await Promise.all(data.map(async (application) => {
      const cvUrl = application.cv_object_path
        ? await signedCvUrl(application.cv_object_path)
        : '';
      return renderApplicantCard(application, cvUrl);
    }));
    container.innerHTML = cards.join('');
  }

  async function submitApplication(event) {
    event.preventDefault();
    setMessage(formMessage, '');
    const form = event.currentTarget;
    let user;
    try {
      user = await getVerifiedUser();
    } catch (error) {
      if (error.code === 'AUTH_REQUIRED') {
        setMessage(formMessage, 'Sign in or create an account before submitting your application.', true);
        await openAuthModal();
      } else {
        setMessage(formMessage, formatAuthError(error), true);
      }
      return;
    }

    const file = $('cv_file').files[0];
    const role = $('a_role').value.trim();
    const country = $('a_country').value;
    const sector = document.querySelector('input[name="sector"]:checked')?.value;
    const fullName = $('full_name').value.trim();
    const phone = $('phone').value.trim();
    const experience = Number($('experience').value);
    const consent = $('consent').checked;
    const fileExtension = file?.name.split('.').pop().toLowerCase();
    const compactPhone = phone.replace(/[\s\-()]/g, '');
    const phoneMatch = compactPhone.match(/^(?:\+?254|0)([71]\d{8})$/);

    if (!isValidApplicantName(fullName)) {
      setMessage(formMessage, 'Enter a realistic name using at least two letters. Only letters, spaces, hyphens, and apostrophes are allowed.', true);
      $('full_name').focus();
      return;
    }
    if (!phoneMatch) {
      setMessage(formMessage, 'Enter a valid Kenyan phone number.', true);
      $('phone').focus();
      return;
    }
    if (!Number.isInteger(experience) || experience < 0 || experience > 60) {
      setMessage(formMessage, 'Enter a number from 0 to 60 for years of experience.', true);
      $('experience').focus();
      return;
    }
    if (!sector || !sectors[sector]?.includes(role)) {
      setMessage(formMessage, 'Choose a role that belongs to the selected sector.', true);
      return;
    }
    if (!countries.includes(country)) {
      setMessage(formMessage, 'Choose a valid destination country.', true);
      return;
    }
    if (!consent) {
      setMessage(formMessage, 'Please agree to the processing of your application data.', true);
      return;
    }
    if (!file || file.size > 5 * 1024 * 1024 || !['pdf', 'doc', 'docx'].includes(fileExtension)) {
      setMessage(formMessage, 'Upload a PDF or Word CV no larger than 5 MB.', true);
      $('cv_file').focus();
      return;
    }

    let uploadedPath;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      if (!user.email) throw new Error('Your account needs an email address before applying.');
      const { error: profileError } = await supabase
        .from('applicant_profiles')
        .upsert({
          id: user.id,
          full_name: fullName,
          phone,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      if (profileError) throw new Error(`Could not save your profile: ${profileError.message}`);

      const objectPath = `${user.id}/${crypto.randomUUID()}.${fileExtension}`;
      const { data: uploadedFile, error: uploadError } = await supabase.storage
        .from('cvs')
        .upload(objectPath, file, {
          cacheControl: '3600',
          contentType: file.type || 'application/octet-stream',
          upsert: false
        });
      if (uploadError) throw new Error(`Could not upload your CV: ${uploadError.message}`);
      uploadedPath = uploadedFile.path;

      const { data: application, error: applicationError } = await supabase
        .from('applications')
        .insert({
          applicant_id: user.id,
          applicant_name: fullName,
          applicant_email: user.email,
          applicant_phone: `+254${phoneMatch[1]}`,
          sector,
          role,
          country,
          experience_years: experience,
          cv_object_path: uploadedPath,
          cv_original_name: file.name
        })
        .select('reference, status')
        .single();
      if (applicationError) {
        const cleanup = await supabase.storage.from('cvs').remove([uploadedPath]);
        if (cleanup.error) console.error('Could not remove CV after failed application insert:', cleanup.error);
        uploadedPath = null;
        if (applicationError.code === '23505') {
          throw new Error('You have already applied for this role in this country.');
        }
        throw new Error(`Could not save your application: ${applicationError.message}`);
      }

      setMessage(
        formMessage,
        `Application received. Your reference number is ${application.reference}. Receiving your application does not guarantee a job or a visa.`
      );
      form.reset();
      document.querySelector('input[name="sector"][value="healthcare"]').checked = true;
      const selectedCountry = $('country').selectedOptions[0];
      $('a_country').value = selectedCountry?.value ? selectedCountry.textContent : '';
      $('a_role').value = $('role').value.trim();
      if (!document.getElementById('applicantDashboard').hidden) {
        await loadApplicantApplications(user);
      }
    } catch (error) {
      if (uploadedPath) {
        const cleanup = await supabase.storage.from('cvs').remove([uploadedPath]);
        if (cleanup.error) console.error('Could not clean up uploaded CV:', cleanup.error);
      }
      const message = error.code === 'AUTH_REQUIRED'
        ? 'Sign in before submitting an application.'
        : error.message || 'Could not submit your application.';
      setMessage(formMessage, message, true);
      if (message.startsWith('Sign in')) await openAuthModal();
    } finally {
      submit.disabled = false;
    }
  }

  async function initialize() {
    const config = await getSupabaseConfig();
    if (!window.supabase?.createClient || !config.url || !config.anonKey) {
      throw new Error('Supabase client or public configuration is unavailable.');
    }
    supabase = window.supabase.createClient(
      config.url,
      config.anonKey
    );

    $('accountBtn').addEventListener('click', openAuthModal);
    $('openPortalBtn').addEventListener('click', openAuthModal);
    $('refreshApplicationsBtn').addEventListener('click', async () => {
      try {
        await loadApplicantApplications(await getVerifiedUser());
      } catch (error) {
        setMessage($('applicantDashboardMessage'), error.message, true);
      }
    });
    $('modalClose').addEventListener('click', () => { modal.hidden = true; });
    const signOut = async () => {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setMessage($('applicantDashboardMessage'), `Could not sign out: ${error.message}`, true);
        return;
      }
      $('applicantDashboard').hidden = true;
      modal.hidden = true;
    };
    $('signOutBtn').addEventListener('click', signOut);
    modal.addEventListener('click', (event) => {
      if (event.target === modal) modal.hidden = true;
    });

    const { data } = await supabase.auth.getSession();
    sessionUser = data.session?.user || null;
    updateAccountUi(sessionUser);
    supabase.auth.onAuthStateChange((_event, session) => {
      sessionUser = session?.user || null;
      updateAccountUi(sessionUser);
      if (!sessionUser) {
        $('applicantDashboard').hidden = true;
        $('applicantApplications').replaceChildren();
      }
    });
  }

  $('applyForm').addEventListener('submit', (event) => {
    if (!supabase) {
      event.preventDefault();
      setMessage(formMessage, 'Application services are not configured. Please try again later.', true);
      return;
    }
    submitApplication(event);
  });

  initialize().catch((error) => {
    console.error('Supabase initialization failed:', error);
    const message = `Application services are unavailable: ${error.message}`;
    setMessage(formMessage, message, true);
    $('accountBtn').disabled = true;
    $('openPortalBtn').disabled = true;
  });
})();
