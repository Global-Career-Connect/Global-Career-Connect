(function (root, factory) {
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_CV_PREVIEW = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const cvDataTools = root.GCC_CV_DATA
    || (typeof module !== 'undefined' && module.exports ? require('./cv-data') : null);
  let modal;
  let documentElement;
  let previousFocus;

  function text(tag, className, value) {
    const element = root.document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    return element;
  }

  function isAllCaps(value) {
    const letters = String(value ?? '').match(/\p{L}/gu)?.join('') || '';
    return Boolean(letters) && letters === letters.toLocaleUpperCase()
      && letters !== letters.toLocaleLowerCase();
  }

  function titleCase(value) {
    const source = String(value ?? '');
    if (!isAllCaps(source)) return source;
    return source.toLocaleLowerCase().replace(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu, (word) => (
      word.charAt(0).toLocaleUpperCase() + word.slice(1)
    ));
  }

  function sentenceCase(value) {
    const source = String(value ?? '');
    if (!isAllCaps(source)) return source;
    return source.toLocaleLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_match, prefix, letter) => (
      prefix + letter.toLocaleUpperCase()
    ));
  }

  function formatDate(value) {
    if (!value) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return value;
    return new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(date);
  }

  function formatExperiencePeriod(entry) {
    if (entry.duration) return entry.duration;
    return [
      formatDate(entry.startDate),
      entry.current ? 'Present' : formatDate(entry.endDate)
    ].filter(Boolean).join(' – ');
  }

  function ensureModal() {
    if (modal || !root.document) return modal;
    modal = root.document.createElement('div');
    modal.id = 'cvPreviewModal';
    modal.className = 'cv-preview-backdrop';
    modal.hidden = true;
    modal.innerHTML = `
      <section class="cv-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="cvPreviewHeading">
        <div class="cv-preview-toolbar">
          <h2 id="cvPreviewHeading">CV Preview</h2>
          <div>
            <button type="button" class="btn-submit" data-cv-print>Print / Save as PDF</button>
            <button type="button" class="modal-close" data-cv-close aria-label="Close CV preview">&times;</button>
          </div>
        </div>
        <article class="cv-document" id="cvPreviewDocument" aria-label="Formatted CV"></article>
      </section>`;
    root.document.body.append(modal);
    documentElement = modal.querySelector('#cvPreviewDocument');
    modal.querySelector('[data-cv-close]').addEventListener('click', close);
    modal.querySelector('[data-cv-print]').addEventListener('click', () => root.print());
    modal.addEventListener('click', (event) => {
      if (event.target === modal) close();
    });
    root.document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && modal && !modal.hidden) close();
    });
    return modal;
  }

  function addSection(parent, heading, content) {
    if (!content) return;
    const section = root.document.createElement('section');
    section.className = 'cv-document-section';
    section.append(text('h2', '', heading), content);
    parent.append(section);
  }

  function renderExperience(experience) {
    if (!experience.length) return null;
    const list = root.document.createElement('div');
    list.className = 'cv-document-list';
    experience.forEach((entry) => {
      const item = root.document.createElement('article');
      item.className = 'cv-document-item';
      item.append(
        text('h3', '', titleCase(entry.title)),
        text('p', 'cv-document-meta', [
          titleCase(entry.employer),
          titleCase(entry.location),
          formatExperiencePeriod(entry)
        ].filter(Boolean).join(' · '))
      );
      if (entry.responsibilities) item.append(text('p', 'cv-document-body', sentenceCase(entry.responsibilities)));
      list.append(item);
    });
    return list;
  }

  function renderEducation(education) {
    if (!education.length) return null;
    const list = root.document.createElement('div');
    list.className = 'cv-document-list';
    education.forEach((entry) => {
      const item = root.document.createElement('article');
      item.className = 'cv-document-item';
      item.append(
        text('h3', '', titleCase(entry.qualification)),
        text('p', 'cv-document-meta', [
          titleCase(entry.institution),
          formatDate(entry.completionDate) || entry.yearCompleted
        ].filter(Boolean).join(' · '))
      );
      list.append(item);
    });
    return list;
  }

  function open({ applicant = {}, cvData = {} } = {}) {
    ensureModal();
    if (!modal) return;
    const data = cvDataTools.normalizeCvData(cvData);
    const header = root.document.createElement('header');
    header.className = 'cv-document-header';
    header.append(
      text('h1', '', titleCase(applicant.name || 'Applicant')),
      text('p', 'cv-document-role', [titleCase(applicant.role), titleCase(applicant.country)].filter(Boolean).join(' · '))
    );
    const contact = root.document.createElement('p');
    contact.className = 'cv-document-contact';
    [
      applicant.email || 'Email available after sign in',
      applicant.phone,
      Number.isFinite(Number(applicant.experienceYears))
        ? `${Number(applicant.experienceYears)} years of experience`
        : ''
    ].filter(Boolean).forEach((value) => contact.append(text('span', '', value)));
    header.append(contact);
    documentElement.replaceChildren(header);

    addSection(documentElement, 'Professional Summary',
      data.professionalSummary ? text('p', 'cv-document-body', sentenceCase(data.professionalSummary)) : null);
    addSection(documentElement, 'Work Experience', renderExperience(data.workExperience));
    addSection(documentElement, 'Education & Certifications', renderEducation(data.education));
    const skills = [
      ...data.skills.map(titleCase),
      ...data.languages.map((language) => `${titleCase(language)} (language)`)
    ];
    addSection(documentElement, 'Skills & Languages',
      skills.length ? text('p', 'cv-document-body', skills.join(' · ')) : null);

    previousFocus = root.document.activeElement;
    modal.hidden = false;
    modal.querySelector('[data-cv-close]').focus();
  }

  function close() {
    if (!modal) return;
    modal.hidden = true;
    if (previousFocus?.isConnected) previousFocus.focus();
  }

  return { close, formatDate, formatExperiencePeriod, isAllCaps, open, sentenceCase, titleCase };
});
