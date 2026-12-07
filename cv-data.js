(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GCC_CV_DATA = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function cleanText(value) {
    return String(value ?? '').trim();
  }

  function cleanList(values) {
    const seen = new Set();
    return (Array.isArray(values) ? values : [])
      .map(cleanText)
      .filter((value) => {
        const key = value.toLocaleLowerCase();
        if (!value || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year
      && date.getUTCMonth() === month - 1
      && date.getUTCDate() === day;
  }

  function isFutureDate(value) {
    if (!isValidDate(value)) return false;
    const today = new Date();
    const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const [year, month, day] = value.split('-').map(Number);
    return Date.UTC(year, month - 1, day) > todayUtc;
  }

  function todayLocalIsoDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function normalizeCvData(value = {}) {
    const data = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const workExperience = Array.isArray(data.workExperience) ? data.workExperience : [];
    const education = Array.isArray(data.education) ? data.education : [];
    return {
      professionalSummary: cleanText(data.professionalSummary),
      workExperience: workExperience
        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
          title: cleanText(entry.title),
          employer: cleanText(entry.employer),
          location: cleanText(entry.location),
          startDate: cleanText(entry.startDate),
          endDate: cleanText(entry.endDate),
          current: Boolean(entry.current),
          responsibilities: cleanText(entry.responsibilities),
          duration: cleanText(entry.duration)
        }))
        .filter((entry) => Object.values(entry).some(Boolean)),
      education: education
        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
          qualification: cleanText(entry.qualification),
          institution: cleanText(entry.institution),
          completionDate: cleanText(entry.completionDate),
          yearCompleted: cleanText(entry.yearCompleted)
        }))
        .filter((entry) => Object.values(entry).some(Boolean)),
      skills: cleanList(data.skills),
      languages: cleanList(data.languages)
    };
  }

  function collectCvData(form) {
    const read = (element, field) => element.querySelector(`[data-cv-field="${field}"]`)?.value ?? '';
    const list = (value) => String(value ?? '').split(/[,\n]/);
    return normalizeCvData({
      professionalSummary: form.querySelector('#cvSummary')?.value,
      workExperience: [...form.querySelectorAll('.cv-experience-entry')].map((entry) => ({
        title: read(entry, 'title'),
        employer: read(entry, 'employer'),
        location: read(entry, 'location'),
        startDate: read(entry, 'startDate'),
        endDate: read(entry, 'endDate'),
        current: Boolean(entry.querySelector('[data-cv-field="current"]')?.checked),
        responsibilities: read(entry, 'responsibilities')
      })),
      education: [...form.querySelectorAll('.cv-education-entry')].map((entry) => ({
        qualification: read(entry, 'qualification'),
        institution: read(entry, 'institution'),
        completionDate: read(entry, 'completionDate')
      })),
      skills: list(form.querySelector('#cvSkills')?.value),
      languages: list(form.querySelector('#cvLanguages')?.value)
    });
  }

  function validateCvData(value) {
    const data = normalizeCvData(value);
    const errors = [];
    if (!data.professionalSummary) errors.push('Add a professional summary.');

    data.workExperience.forEach((entry, index) => {
      const legacyDuration = entry.duration && !entry.startDate && !entry.endDate;
      const missingCommonFields = !entry.title || !entry.employer || !entry.location || !entry.responsibilities;
      if (missingCommonFields || (legacyDuration
        ? !entry.duration
        : !entry.startDate || (!entry.current && !entry.endDate))) {
        errors.push(`Complete or remove work experience entry ${index + 1}.`);
        return;
      }
      if (legacyDuration) return;
      if (entry.startDate && !isValidDate(entry.startDate)) {
        errors.push(`Enter a valid start date for work experience entry ${index + 1}.`);
      } else if (isFutureDate(entry.startDate)) {
        errors.push(`Start date for work experience entry ${index + 1} cannot be in the future.`);
      }
      if (entry.endDate && !isValidDate(entry.endDate)) {
        errors.push(`Enter a valid end date for work experience entry ${index + 1}.`);
      } else if (isFutureDate(entry.endDate)) {
        errors.push(`End date for work experience entry ${index + 1} cannot be in the future.`);
      } else if (entry.startDate && entry.endDate && entry.endDate < entry.startDate) {
        errors.push(`End date for work experience entry ${index + 1} cannot be earlier than its start date.`);
      }
    });
    data.education.forEach((entry, index) => {
      if (!entry.qualification || !entry.institution || (!entry.completionDate && !entry.yearCompleted)) {
        errors.push(`Complete or remove education entry ${index + 1}.`);
      } else if (entry.completionDate && !isValidDate(entry.completionDate)) {
        errors.push(`Enter a valid completion date for education entry ${index + 1}.`);
      } else if (isFutureDate(entry.completionDate)) {
        errors.push(`Completion date for education entry ${index + 1} cannot be in the future.`);
      } else if (entry.yearCompleted && !/^\d{4}$/.test(entry.yearCompleted)) {
        errors.push(`Enter a four-digit completion year for education entry ${index + 1}.`);
      }
    });
    if (!data.workExperience.length && !data.education.length) {
      errors.push('Add at least one work experience or education entry.');
    }
    if (!data.skills.length) errors.push('Add at least one key skill.');
    return errors;
  }

  function hasCvData(value) {
    const data = normalizeCvData(value);
    return Boolean(
      data.professionalSummary
      || data.workExperience.length
      || data.education.length
      || data.skills.length
      || data.languages.length
    );
  }

  return {
    collectCvData,
    hasCvData,
    isFutureDate,
    isValidDate,
    normalizeCvData,
    todayLocalIsoDate,
    validateCvData
  };
});
