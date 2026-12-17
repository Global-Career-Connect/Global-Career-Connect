const test = require('node:test');
const assert = require('node:assert/strict');
const { app } = require('../server');
const {
  formatAuthError,
  getSupabaseConfig,
  isMissingAuthSession,
  isValidApplicantName,
  validateAuthCredentials
} = require('../auth-utils');

let server;
let baseUrl;
const previousUrl = process.env.SUPABASE_URL;
const previousAnonKey = process.env.SUPABASE_ANON_KEY;
const previousServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

test.before(async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'public-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-secret';
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (previousUrl === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = previousUrl;
  if (previousAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY;
  else process.env.SUPABASE_ANON_KEY = previousAnonKey;
  if (previousServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = previousServiceKey;
});

test('public Supabase config exposes only URL and anon key', async () => {
  const response = await fetch(baseUrl + '/api/config');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    url: 'https://example.supabase.co',
    anonKey: 'public-anon-key'
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('config endpoint fails closed when public settings are missing', async () => {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  try {
    const response = await fetch(baseUrl + '/api/config');
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /SUPABASE_URL and SUPABASE_ANON_KEY/);
  } finally {
    process.env.SUPABASE_URL = url;
    process.env.SUPABASE_ANON_KEY = anonKey;
  }
});

test('Supabase config falls back to public credentials for static hosting', async () => {
  const originalFetch = global.fetch;
  const fallback = {
    url: 'https://umxrefndmnxeznjixvea.supabase.co',
    anonKey: 'sb_publishable_QBlEwgDNaHR64up5AhHA9A_Wv1Yq4k0'
  };
  try {
    global.fetch = async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({
        url: 'https://local.supabase.co',
        anonKey: 'local-anon-key'
      })
    });
    assert.deepEqual(await getSupabaseConfig(), {
      url: 'https://local.supabase.co',
      anonKey: 'local-anon-key'
    });

    global.fetch = async () => ({
      ok: false,
      headers: { get: () => 'text/html' },
      json: async () => { throw new Error('Not JSON'); }
    });
    assert.deepEqual(await getSupabaseConfig(), fallback);

    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.deepEqual(await getSupabaseConfig(), fallback);
  } finally {
    global.fetch = originalFetch;
  }
});

test('serves a public applicant page and a separate admin workspace', async () => {
  const page = await fetch(baseUrl + '/');
  const applicantView = await fetch(baseUrl + '/index.html?view=applicant');
  assert.equal(page.status, 200);
  assert.equal(applicantView.status, 200);
  const html = await page.text();
  assert.match(html, /id="applicantDashboard"/);
  assert.match(html, /id="cvSummary"/);
  assert.match(html, /id="previewDraftCv"/);
  assert.match(html, /data-cv-field="startDate" type="date"/);
  assert.match(html, /data-cv-field="endDate" type="date"/);
  assert.match(html, /data-cv-field="completionDate" type="date"/);
  assert.match(html, /id="latestApplicationStatus"/);
  assert.doesNotMatch(html, /<input[^>]+type="file"[^>]+id="cv_file"/);
  assert.doesNotMatch(html, /\badmin\b/i);
  assert.match(html, /src="\.\/portal\.js"/);
  assert.match(html, /src="\.\/auth-utils\.js"/);
  assert.match(html, /src="\.\/cv-data\.js"/);
  assert.match(html, /src="\.\/cv-preview\.js"/);
  assert.doesNotMatch(html, /(?:src|href)=["']\/(?!\/)/);

  const portal = await fetch(baseUrl + '/portal.js');
  assert.equal(portal.status, 200);
  const portalScript = await portal.text();
  assert.match(portalScript, /auth\.getUser\(\)/);
  assert.match(portalScript, /window\.location\.replace\('\.\/admin\.html'\)/);
  assert.match(portalScript, /view.*applicant/);
  assert.match(portalScript, /loadLatestApplicationStatus/);
  assert.match(portalScript, /Your latest application/);
  assert.match(portalScript, /emailRedirectTo:\s*window\.location\.origin \+ window\.location\.pathname/);
  for (const script of ['cv-data.js', 'cv-preview.js']) {
    const response = await fetch(`${baseUrl}/${script}`);
    assert.equal(response.status, 200);
  }

  const adminPage = await fetch(baseUrl + '/admin.html');
  assert.equal(adminPage.status, 200);
  assert.equal(adminPage.headers.get('cache-control'), 'no-store');
  const adminHtml = await adminPage.text();
  assert.match(adminHtml, /id="adminWorkspace"[^>]*hidden/);
  assert.match(adminHtml, /id="viewGeneratedCv"/);
  assert.match(adminHtml, /id="downloadUploadedCv"/);
  assert.match(adminHtml, /<th scope="col">Payment<\/th>/);
  assert.match(adminHtml, /src="\.\/cv-preview\.js"/);
  assert.match(adminHtml, /id="adminSignIn"/);
  assert.match(adminHtml, /src="\.\/admin\.js"/);
  assert.match(adminHtml, /href="\.\/index\.html\?view=applicant"/);
  assert.doesNotMatch(adminHtml, /(?:src|href)=["']\/(?!\/)/);

  const adminScript = await fetch(baseUrl + '/admin.js');
  assert.equal(adminScript.status, 200);
  const adminCode = await adminScript.text();
  assert.match(adminCode, /from\('user_roles'\)/);
  assert.match(adminCode, /createSignedUrl[\s\S]*download: application\.cv_original_name \|\| true/);
  assert.match(adminCode, /\.select\([^)]*cv_data/);
  assert.match(adminCode, /GCC_CV_PREVIEW\.open/);
  assert.match(adminCode, /isLiveVerifiedPayment/);

  const checkoutPage = await fetch(baseUrl + '/checkout.html');
  assert.equal(checkoutPage.status, 200);
  const checkoutHtml = await checkoutPage.text();
  assert.match(checkoutHtml, /SAFARICOM DARAJA SANDBOX/);
  assert.match(checkoutHtml, /name="paymentMethod" value="stk" checked/);
  assert.match(checkoutHtml, /name="paymentMethod" value="till"/);
  assert.match(checkoutHtml, /id="payNow"/);
  assert.match(checkoutHtml, /id="paymentPending"/);
  const checkoutScript = await fetch(baseUrl + '/checkout.js');
  assert.equal(checkoutScript.status, 200);
  const checkoutCode = await checkoutScript.text();
  assert.match(checkoutCode, /functions\.invoke\('mpesa-stk-push'/);
  assert.match(checkoutCode, /refreshPaymentStatus/);
  assert.doesNotMatch(checkoutCode, /simulated|confirm_simulated_application_payment/i);
});

test('frontend contains no service-role key or SQLite application path', async () => {
  const [page, appScript, portalScript, adminScript, authUtils] = await Promise.all([
    fetch(baseUrl + '/').then((response) => response.text()),
    fetch(baseUrl + '/app.js').then((response) => response.text()),
    fetch(baseUrl + '/portal.js').then((response) => response.text()),
    fetch(baseUrl + '/admin.js').then((response) => response.text()),
    fetch(baseUrl + '/auth-utils.js').then((response) => response.text())
  ]);
  const clientCode = `${page}\n${appScript}\n${portalScript}\n${adminScript}\n${authUtils}`;
  assert.doesNotMatch(clientCode, /SUPABASE_SERVICE_ROLE_KEY|server-only-secret|applications\.sqlite|gcc_applications/);
});

test('frontend sector, role, country, and status values match the configured schema', async () => {
  const [page, appScript, adminPage, adminScript] = await Promise.all([
    fetch(baseUrl + '/').then((response) => response.text()),
    fetch(baseUrl + '/app.js').then((response) => response.text()),
    fetch(baseUrl + '/admin.html').then((response) => response.text()),
    fetch(baseUrl + '/admin.js').then((response) => response.text())
  ]);
  const sectors = [...page.matchAll(/name="sector" value="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(sectors, ['healthcare', 'security', 'domestic', 'casual']);
  assert.doesNotMatch(page, /name="national_id"|GCC-2026-/);

  const expectedStatuses = [
    'submitted', 'under_review', 'documents_verified', 'interview_scheduled',
    'shortlisted', 'rejected', 'visa_processing', 'approved', 'withdrawn'
  ];
  const statusBlock = adminScript.match(/const statuses = \[([\s\S]*?)\];/);
  assert.ok(statusBlock);
  assert.deepEqual([...statusBlock[1].matchAll(/'([^']+)'/g)].map((match) => match[1]), expectedStatuses);

  const countrySelect = page.match(/<select id="country"[\s\S]*?<\/select>/);
  assert.ok(countrySelect);
  const roleOptions = [...countrySelect[0].matchAll(/<option value="([^"]+)">/g)]
    .map((match) => match[1])
    .filter(Boolean);
  assert.deepEqual(roleOptions, ['Dubai', 'Qatar', 'USA', 'Canada', 'United Kingdom']);
  assert.match(adminPage, /id="applicationSearch"/);
  assert.match(adminPage, /id="statusFilter"/);
  assert.match(adminPage, /id="sectorFilter"/);
  assert.match(adminScript, /\.range\(from, from \+ pageSize - 1\)/);
  const drawerStatus = adminPage.match(/<select id="drawerStatus">([\s\S]*?)<\/select>/);
  assert.ok(drawerStatus);
  assert.deepEqual([...drawerStatus[1].matchAll(/<option value="([^"]+)">/g)].map((match) => match[1]), expectedStatuses);
  assert.match(adminScript, /history\.changed_by !== user\.id/);
  assert.match(appScript, /healthcare: \['Nursing', 'Caregiving'\]/);
  assert.match(appScript, /security: \['Security Guard'\]/);
  assert.match(appScript, /domestic: \['House Help'\]/);
  assert.match(appScript, /casual: \['Casual Worker'\]/);
});

test('auth errors are mapped to clear user-facing messages', () => {
  assert.match(formatAuthError(new TypeError('Failed to fetch')), /authentication server could not be reached/i);
  assert.equal(formatAuthError({ message: 'Invalid login credentials' }), 'Invalid email or password.');
  assert.match(formatAuthError({ message: 'User already registered' }), /account with this email already exists/i);
  assert.match(formatAuthError({ message: 'Invalid API key' }), /key belongs to this project/i);
  assert.equal(isMissingAuthSession({ message: 'Auth session missing!' }), true);
});

test('auth credentials and applicant names are validated before submission', () => {
  assert.equal(validateAuthCredentials('not-an-email', 'long-password', true), 'Enter a valid email address.');
  assert.equal(validateAuthCredentials('person@example.com', 'short', true), 'Choose a password with at least 8 characters.');
  assert.equal(validateAuthCredentials('person@example.com', 'short', false), '');
  assert.equal(isValidApplicantName('Amara Okafor'), true);
  assert.equal(isValidApplicantName("Anne-Marie O'Neil"), true);
  assert.equal(isValidApplicantName('A'), false);
  assert.equal(isValidApplicantName('123 Fake'), false);
  assert.equal(isValidApplicantName('!!!'), false);
});
