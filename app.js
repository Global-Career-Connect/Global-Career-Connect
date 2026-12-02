/* Global Career Connect: sector, role and application logic */

// Edit this list to change sectors and their roles.
const SECTORS = {
  healthcare: ['Nursing', 'Caregiving'],
  security: ['Security Guard'],
  domestic: ['House Help'],
  casual: ['Casual Worker']
};
SECTORS.all = [].concat(SECTORS.healthcare, SECTORS.security, SECTORS.domestic, SECTORS.casual);

// Set to your backend address (e.g. "/api/apply.php") once it exists. While empty,
// applications are saved only in this browser (localStorage) for testing.
const API_URL = '';

const $ = (id) => document.getElementById(id);
const form = $('searchForm');
const role = $('role');
const list = $('roleList');
const roleField = role.closest('.field');
const country = $('country');
let activeIndex = -1;

function currentSector() {
  return form.querySelector('input[name="sector"]:checked').value;
}

/* ---------- Role dropdown ---------- */
function renderRoles(filter = '') {
  const roles = SECTORS[currentSector()].filter((r) => r.toLowerCase().includes(filter.toLowerCase()));
  list.innerHTML = '';
  activeIndex = -1;
  if (!roles.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No matching roles';
    list.appendChild(li);
    return;
  }
  roles.forEach((r, i) => {
    const li = document.createElement('li');
    li.role = 'option';
    li.id = 'role-opt-' + i;
    li.textContent = r;
    li.setAttribute('aria-selected', String(r === role.value));
    li.addEventListener('mousedown', (e) => { e.preventDefault(); chooseRole(r); });
    list.appendChild(li);
  });
}
function openList(filter = '') {
  renderRoles(filter);
  list.hidden = false;
  role.setAttribute('aria-expanded', 'true');
  roleField.classList.add('open');
}
function closeList() {
  list.hidden = true;
  role.setAttribute('aria-expanded', 'false');
  roleField.classList.remove('open');
}
function chooseRole(r) {
  role.value = r;
  closeList();
  syncApplyForm();
}
function highlight(i) {
  const items = [...list.querySelectorAll('[role="option"]')];
  if (!items.length) return;
  activeIndex = (i + items.length) % items.length;
  items.forEach((el, n) => el.classList.toggle('active', n === activeIndex));
  role.setAttribute('aria-activedescendant', items[activeIndex].id);
  items[activeIndex].scrollIntoView({ block: 'nearest' });
}

role.addEventListener('click', () => openList());
role.addEventListener('focus', () => { if (list.hidden) openList(); });
role.addEventListener('input', () => { openList(role.value); syncApplyForm(); });
role.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) openList(); highlight(activeIndex + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) openList(); highlight(activeIndex - 1); }
  else if (e.key === 'Enter' && !list.hidden && activeIndex >= 0) { e.preventDefault(); chooseRole(list.querySelectorAll('[role="option"]')[activeIndex].textContent); }
  else if (e.key === 'Escape') closeList();
});
$('roleToggle').addEventListener('click', () => { if (list.hidden) { role.focus(); openList(); } else closeList(); });
document.addEventListener('click', (e) => { if (!roleField.contains(e.target) && !e.target.closest('.sectors')) closeList(); });

/* ---------- Sector buttons ---------- */
form.querySelectorAll('input[name="sector"]').forEach((radio) => {
  // "click" (not "change") so choosing the same sector again reopens its roles
  radio.addEventListener('click', () => {
    if (role.value && !SECTORS[radio.value].includes(role.value)) role.value = '';
    openList();
    syncApplyForm();
  });
});

/* ---------- Search panel -> application form ---------- */
function syncApplyForm() {
  const c = country.selectedOptions[0];
  $('a_country').value = c && c.value ? c.textContent : '';
  $('a_role').value = role.value.trim();
}
country.addEventListener('change', syncApplyForm);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  syncApplyForm();
  closeList();
  $('apply').scrollIntoView({ behavior: 'smooth' });
  $('full_name').focus({ preventScroll: true });
});

/* ---------- Validation ---------- */
function normalisePhone(v) {
  const s = v.replace(/[\s\-()]/g, '');
  const m = s.match(/^(?:\+?254|0)([71]\d{8})$/);   // Kenyan mobile numbers
  return m ? '+254' + m[1] : null;
}
const checks = {
  full_name: (v) => (v.trim().split(/\s+/).length >= 2 ? '' : 'Enter your full name (at least two names).'),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'Enter a valid email address.'),
  phone: (v) => (normalisePhone(v) ? '' : 'Enter a valid Kenyan phone number, e.g. 0712 345 678 or +254 712 345 678.'),
  national_id: (v) => (/^\d{7,9}$/.test(v.trim()) ? '' : 'Enter your National ID number (7 to 9 digits).'),
  experience: (v) => {
    if (v.trim() === '') return 'Enter your years of experience (0 if none).';
    const n = Number(v);
    return n >= 0 && n <= 60 ? '' : 'Enter a number from 0 to 60.';
  }
};
function setErr(id, msg) {
  const err = $('e_' + id);
  err.textContent = msg;
  const input = $(id) || $('cv_file');
  input.closest('.f, .consent').classList.toggle('invalid', !!msg);
  input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  if (err) input.setAttribute('aria-describedby', 'e_' + id);
}
Object.keys(checks).forEach((id) => {
  $(id).addEventListener('blur', () => setErr(id, checks[id]($(id).value)));
});

/* ---------- Submit ---------- */
const applyForm = $('applyForm');
const msg = $('formMsg');

applyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.className = 'form-msg'; msg.textContent = '';
  let first = null;
  const fail = (id, text, el) => { setErr(id, text); if (text && !first) first = el || $(id); };

  Object.keys(checks).forEach((id) => fail(id, checks[id]($(id).value)));
  const file = $('cv_file').files[0];
  fail('cv', !file ? 'Upload your CV.' : file.size > 5 * 1024 * 1024 ? 'CV must be 5 MB or smaller.' : !/\.(pdf|docx?)$/i.test(file.name) ? 'CV must be a PDF or Word file.' : '', $('cv_file'));
  $('e_consent').textContent = $('consent').checked ? '' : 'Please agree to continue.';
  if (!$('consent').checked && !first) first = $('consent');

  if (!$('a_country').value || !$('a_role').value) {
    msg.className = 'form-msg bad';
    msg.textContent = 'Choose a country and a target role in the search panel at the top, then press Apply Now.';
    return;
  }
  if (first) { first.focus(); return; }

  const record = {
    reference: 'GCC-' + Date.now().toString(36).toUpperCase(),
    submitted_at: new Date().toISOString(),
    sector: currentSector(),
    country: $('a_country').value,
    role: $('a_role').value,
    full_name: $('full_name').value.trim(),
    email: $('email').value.trim(),
    phone: normalisePhone($('phone').value),
    national_id: $('national_id').value.trim(),
    experience_years: Number($('experience').value),
    cv_filename: file.name
  };

  try {
    if (API_URL) {
      const data = new FormData();
      Object.entries(record).forEach(([k, v]) => data.append(k, v));
      data.append('cv', file);
      const res = await fetch(API_URL, { method: 'POST', body: data });
      if (!res.ok) throw new Error('Server error');
    } else {
      const saved = JSON.parse(localStorage.getItem('gcc_applications') || '[]');
      if (saved.some((a) => a.national_id === record.national_id && a.role === record.role && a.country === record.country)) {
        msg.className = 'form-msg bad';
        msg.textContent = 'You have already applied for this role in this country.';
        return;
      }
      saved.push(record);
      localStorage.setItem('gcc_applications', JSON.stringify(saved));
    }
  } catch (err) {
    msg.className = 'form-msg bad';
    msg.textContent = 'We could not submit your application. Please try again.';
    return;
  }

  msg.className = 'form-msg ok';
  msg.textContent = 'Application received. Your reference number is ' + record.reference + '. Receiving your application does not guarantee a job or a visa.';
  applyForm.reset();
  syncApplyForm();
  msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

syncApplyForm();

// Hero CV button -> jump to apply + open CV upload
(function () {
  const b = document.getElementById('cvButton');
  if (!b) return;
  b.addEventListener('click', () => {
    const applySection = document.getElementById('apply');
    if (applySection) applySection.scrollIntoView({ behavior: 'smooth' });
    const cv = document.getElementById('cv_file');
    if (cv) { try { cv.click(); } catch (_) {} }
  });
})();
