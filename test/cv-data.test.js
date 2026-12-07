const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasCvData,
  isFutureDate,
  isValidDate,
  normalizeCvData,
  todayLocalIsoDate,
  validateCvData
} = require('../cv-data');
const {
  formatDate,
  formatExperiencePeriod,
  sentenceCase,
  titleCase
} = require('../cv-preview');

const validExperience = {
  title: 'Registered Nurse',
  employer: 'City Hospital',
  location: 'Nairobi',
  duration: '2021–Present',
  responsibilities: 'Provided patient care and supported clinical teams.'
};

test('CV data is trimmed, deduplicated, and retains structured entries', () => {
  const cv = normalizeCvData({
    professionalSummary: '  Experienced nurse.  ',
    workExperience: [validExperience],
    education: [{ qualification: 'BSc Nursing', institution: 'University', yearCompleted: '2020' }],
    skills: [' Patient care ', 'patient care', 'Teamwork'],
    languages: ['English', ' Swahili ']
  });
  assert.equal(cv.professionalSummary, 'Experienced nurse.');
  assert.equal(cv.workExperience[0].title, 'Registered Nurse');
  assert.deepEqual(cv.skills, ['Patient care', 'Teamwork']);
  assert.deepEqual(cv.languages, ['English', 'Swahili']);
  assert.equal(validateCvData(cv).length, 0);
  assert.equal(hasCvData(cv), true);
});

test('CV validation requires a summary, one complete experience or education entry, and skills', () => {
  assert.deepEqual(validateCvData({}), [
    'Add a professional summary.',
    'Add at least one work experience or education entry.',
    'Add at least one key skill.'
  ]);
  assert.deepEqual(validateCvData({
    professionalSummary: 'Experienced professional.',
    workExperience: [{ ...validExperience, employer: '' }],
    skills: ['Communication']
  }), ['Complete or remove work experience entry 1.']);
  assert.deepEqual(validateCvData({
    professionalSummary: 'Experienced professional.',
    education: [{ qualification: 'Certificate', institution: 'College', yearCompleted: '2023' }],
    skills: ['Communication']
  }), []);
  assert.deepEqual(validateCvData({
    professionalSummary: 'Experienced professional.',
    education: [{ qualification: 'Certificate', institution: 'College', yearCompleted: '20X3' }],
    skills: ['Communication']
  }), ['Enter a four-digit completion year for education entry 1.']);
});

test('empty default database values are not treated as generated CVs', () => {
  assert.equal(hasCvData(null), false);
  assert.equal(hasCvData({}), false);
  assert.equal(hasCvData({ skills: [''] }), false);
});

test('calendar CV dates reject invalid, future, and reversed dates', () => {
  assert.equal(todayLocalIsoDate(new Date(2024, 0, 2)), '2024-01-02');
  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2023-02-29'), false);
  assert.equal(isFutureDate(future), true);

  const base = {
    professionalSummary: 'Experienced professional.',
    skills: ['Communication'],
    workExperience: [{
      title: 'Analyst',
      employer: 'Example Org',
      location: 'Nairobi',
      startDate: '2022-01-01',
      endDate: '2021-01-01',
      responsibilities: 'Analyzed reports.'
    }]
  };
  assert.deepEqual(validateCvData(base), [
    'End date for work experience entry 1 cannot be earlier than its start date.'
  ]);
  assert.match(validateCvData({
    ...base,
    workExperience: [{ ...base.workExperience[0], startDate: future, endDate: '', current: true }]
  })[0], /Start date .* cannot be in the future/);
  assert.match(validateCvData({
    professionalSummary: 'Experienced professional.',
    skills: ['Communication'],
    education: [{ qualification: 'Certificate', institution: 'College', completionDate: future }]
  })[0], /Completion date .* cannot be in the future/);
  assert.equal(validateCvData({
    ...base,
    workExperience: [{ ...base.workExperience[0], startDate: today, endDate: '', current: true }]
  }).length, 0);
});

test('older plain-year CV records remain renderable and all-caps copy is normalized only when needed', () => {
  const older = normalizeCvData({
    workExperience: [{ ...validExperience, duration: '2021-PRESENT' }],
    education: [{ qualification: 'CERTIFICATE', institution: 'COLLEGE', yearCompleted: '2020' }]
  });
  assert.equal(older.workExperience[0].duration, '2021-PRESENT');
  assert.equal(older.education[0].yearCompleted, '2020');
  assert.equal(titleCase('JOHN TEST'), 'John Test');
  assert.equal(titleCase('Registered Nurse'), 'Registered Nurse');
  assert.equal(sentenceCase('PROVIDED PATIENT CARE. SUPPORTED THE TEAM.'), 'Provided patient care. Supported the team.');
  assert.equal(sentenceCase('Provided patient care.'), 'Provided patient care.');
  assert.equal(formatExperiencePeriod({
    startDate: '2022-01-01',
    endDate: '',
    current: true
  }), `${formatDate('2022-01-01')} – Present`);
  assert.equal(formatExperiencePeriod({ duration: '2019–2021' }), '2019–2021');
  assert.match(formatDate('2020-06-15'), /2020/);
  assert.equal(formatDate('2020'), '2020');
});
