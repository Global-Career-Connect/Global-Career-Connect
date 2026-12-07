/* Global Career Connect: sector, role and application logic */

// Edit this list to change sectors and their roles.
const SECTORS = {
  healthcare: ['Nursing', 'Caregiving'],
  security: ['Security Guard'],
  domestic: ['House Help'],
  casual: ['Casual Worker']
};
window.GCC_SECTORS = SECTORS;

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
window.GCC_NORMALISE_PHONE = normalisePhone;
const checks = {
  full_name: (v) => (window.GCC_AUTH_UTILS.isValidApplicantName(v) ? '' : 'Enter a realistic name using at least two letters.'),
  phone: (v) => (normalisePhone(v) ? '' : 'Enter a complete Kenyan mobile number: 10 digits starting 07/01, or 12 digits with 254/+254.'),
  experience: (v) => {
    if (v.trim() === '') return 'Enter your years of experience (0 if none).';
    const n = Number(v);
    return n >= 0 && n <= 60 ? '' : 'Enter a number from 0 to 60.';
  }
};
function setErr(id, msg) {
  const err = $('e_' + id);
  err.textContent = msg;
  const input = $(id);
  input.closest('.f, .consent').classList.toggle('invalid', !!msg);
  input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  if (msg) input.setAttribute('aria-describedby', 'e_' + id);
  else input.removeAttribute('aria-describedby');
}
window.GCC_SET_FIELD_ERROR = setErr;

function configureCvDateInputs(container) {
  const maximum = window.GCC_CV_DATA.todayLocalIsoDate();
  container.querySelectorAll('input[type="date"]').forEach((input) => {
    input.max = maximum;
  });
  container.querySelectorAll('.cv-experience-entry').forEach((entry) => {
    const startDate = entry.querySelector('[data-cv-field="startDate"]');
    const endDate = entry.querySelector('[data-cv-field="endDate"]');
    if (!startDate || !endDate) return;
    const updateEndDateRange = () => {
      endDate.min = startDate.value || '';
      if (startDate.value && endDate.value && endDate.value < startDate.value) {
        endDate.value = '';
        endDate.dispatchEvent(new Event('input', { bubbles: true }));
        endDate.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    if (!startDate.dataset.endDateRangeBound) {
      startDate.addEventListener('change', updateEndDateRange);
      startDate.dataset.endDateRangeBound = 'true';
    }
    updateEndDateRange();
  });
}

Object.keys(checks).forEach((id) => {
  $(id).addEventListener('blur', () => setErr(id, checks[id]($(id).value)));
});

window.GCC_PAYMENT_MSISDN.attachPhoneInput($('phone'));
configureCvDateInputs($('applyForm'));
syncApplyForm();

function addCvEntry(container, kind) {
  const experience = kind === 'experience';
  const fields = experience
    ? [
      ['Role / Title', 'title', 'text', ''],
      ['Employer / Organization', 'employer', 'text', ''],
      ['Location', 'location', 'text', ''],
      ['Start Date', 'startDate', 'date', ''],
      ['End Date', 'endDate', 'date', ''],
      ['Key Responsibilities', 'responsibilities', 'textarea', '']
    ]
    : [
      ['Qualification / Certificate', 'qualification', 'text', ''],
      ['Institution', 'institution', 'text', ''],
      ['Completion Date', 'completionDate', 'date', '']
    ];
  const number = container.children.length + 1;
  const entry = document.createElement('fieldset');
  entry.className = `cv-entry cv-${kind}-entry`;
  const legend = document.createElement('legend');
  legend.textContent = `${experience ? 'Experience' : 'Education'} ${number}`;
  entry.append(legend);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'cv-remove-entry';
  remove.dataset.removeCvEntry = '';
  remove.setAttribute('aria-label', `Remove ${experience ? 'experience' : 'education'} ${number}`);
  remove.textContent = 'Remove';
  entry.append(remove);

  if (experience) {
    const currentLabel = document.createElement('label');
    currentLabel.className = 'cv-current-role';
    const current = document.createElement('input');
    current.type = 'checkbox';
    current.dataset.cvField = 'current';
    currentLabel.append(current, document.createTextNode(' Currently working here'));
    entry.append(currentLabel);
  }

  fields.forEach(([labelText, field, type, placeholder]) => {
    const label = document.createElement('label');
    label.textContent = labelText;
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    input.dataset.cvField = field;
    if (type !== 'textarea') input.type = type;
    if (placeholder) input.placeholder = placeholder;
    if (type !== 'date') input.maxLength = field === 'responsibilities' ? 3000 : 180;
    if (field === 'responsibilities') input.rows = 3;
    label.append(input);
    if (field === 'responsibilities') label.classList.add('cv-entry-wide');
    entry.append(label);
  });
  container.append(entry);
  configureCvDateInputs(entry);
  renumberCvEntries(container, kind);
  validateVisibleFields();
  entry.querySelector('input, textarea').focus();
}

function renumberCvEntries(container, kind) {
  const label = kind === 'experience' ? 'Experience' : 'Education';
  [...container.children].forEach((entry, index) => {
    const number = index + 1;
    entry.querySelector('legend').textContent = `${label} ${number}`;
    entry.querySelector('[data-remove-cv-entry]')
      .setAttribute('aria-label', `Remove ${label.toLowerCase()} ${number}`);
  });
}

function openDraftCv() {
  const data = window.GCC_CV_DATA.collectCvData($('applyForm'));
  window.GCC_CV_PREVIEW.open({
    applicant: {
      name: $('full_name').value.trim(),
      role: $('a_role').value.trim(),
      country: $('a_country').value.trim(),
      email: window.GCC_CURRENT_USER_EMAIL || '',
      phone: $('phone').value.trim(),
      experienceYears: $('experience').value
    },
    cvData: data
  });
}

$('addCvExperience').addEventListener('click', () => addCvEntry($('cvExperienceEntries'), 'experience'));
$('addCvEducation').addEventListener('click', () => addCvEntry($('cvEducationEntries'), 'education'));
[$('cvExperienceEntries'), $('cvEducationEntries')].forEach((container) => {
  container.addEventListener('click', (event) => {
    if (event.target.closest('[data-remove-cv-entry]')) {
      event.target.closest('.cv-entry').remove();
      renumberCvEntries(container, container.id === 'cvExperienceEntries' ? 'experience' : 'education');
      validateVisibleFields();
    }
  });
  container.addEventListener('change', (event) => {
    if (event.target.matches('[data-cv-field="current"]')) {
      const endDate = event.target.closest('.cv-entry').querySelector('[data-cv-field="endDate"]');
      endDate.disabled = event.target.checked;
      if (event.target.checked) endDate.value = '';
    }
  });
});
$('previewDraftCv').addEventListener('click', openDraftCv);

function validateVisibleFields() {
  Object.entries(checks).forEach(([id, check]) => {
    const error = $('e_' + id);
    if (error.textContent) setErr(id, check($(id).value));
  });
  const cvError = $('cvBuilderError');
  if (!cvError.hidden) {
    const errors = window.GCC_CV_DATA.validateCvData(window.GCC_CV_DATA.collectCvData($('applyForm')));
    cvError.textContent = errors.join(' ');
    cvError.hidden = errors.length === 0;
  }
  if ($('formMsg').classList.contains('bad')) {
    $('formMsg').textContent = '';
    $('formMsg').classList.remove('bad', 'ok');
  }
}

$('applyForm').addEventListener('input', validateVisibleFields);
$('applyForm').addEventListener('change', validateVisibleFields);

document.getElementById('cvButton').addEventListener('click', () => {
  document.getElementById('apply').scrollIntoView({ behavior: 'smooth' });
  document.getElementById('cvSummary').focus({ preventScroll: true });
});
