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
const checks = {
  full_name: (v) => (window.GCC_AUTH_UTILS.isValidApplicantName(v) ? '' : 'Enter a realistic name using at least two letters.'),
  phone: (v) => (normalisePhone(v) ? '' : 'Enter a valid Kenyan phone number, e.g. 0712 345 678 or +254 712 345 678.'),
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

syncApplyForm();

document.getElementById('cvButton').addEventListener('click', () => {
  document.getElementById('apply').scrollIntoView({ behavior: 'smooth' });
  document.getElementById('cv_file').click();
});
