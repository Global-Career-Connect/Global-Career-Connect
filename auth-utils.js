const PUBLIC_SUPABASE_CONFIG = Object.freeze({
  url: 'https://umxrefndmnxneznjixvea.supabase.co',
  anonKey: 'sb_publishable_QBlewgDNaHR64up5aHHA9A_MvIYq4k0'
});

async function getSupabaseConfig() {
  try {
    const response = await fetch('./api/config', {
      headers: { Accept: 'application/json' }
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !/application\/json/i.test(contentType)) {
      return { ...PUBLIC_SUPABASE_CONFIG };
    }

    const config = await response.json();
    if (typeof config.url !== 'string' || !config.url
      || typeof config.anonKey !== 'string' || !config.anonKey) {
      return { ...PUBLIC_SUPABASE_CONFIG };
    }
    return { url: config.url, anonKey: config.anonKey };
  } catch {
    return { ...PUBLIC_SUPABASE_CONFIG };
  }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function validateAuthCredentials(email, password, signingUp) {
  if (!isValidEmail(email)) return 'Enter a valid email address.';
  if (signingUp && password.length < 8) return 'Choose a password with at least 8 characters.';
  return '';
}

function isValidApplicantName(value) {
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length >= 2
    && [...name.matchAll(/\p{L}/gu)].length >= 2
    && /^\p{L}[\p{L}\p{M}]*(?:[ '-][\p{L}\p{M}]+)*$/u.test(name);
}

function isNetworkError(error) {
  const message = String(error?.message || '');
  return error?.name === 'AuthRetryableFetchError'
    || /failed to fetch|fetch failed|network(?: request)? failed|networkerror|load failed/i.test(message);
}

function isMissingAuthSession(error) {
  return /auth session missing|session missing|not authenticated/i.test(String(error?.message || ''));
}

function formatAuthError(error) {
  if (isNetworkError(error)) {
    return 'The authentication server could not be reached. Check your connection and Supabase URL, then try again.';
  }

  const message = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  if (/invalid api key/.test(message) || code === 'invalid_api_key') {
    return 'Supabase rejected the API key. Check that the publishable or anon key belongs to this project.';
  }
  if (/invalid login credentials|invalid email or password/.test(message) || code === 'invalid_credentials') {
    return 'Invalid email or password.';
  }
  if (/user already registered|already exists|email.*already/.test(message) || code === 'user_already_exists') {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (/invalid email/.test(message) || code === 'email_address_invalid') {
    return 'Enter a valid email address.';
  }
  if (/password.*(weak|short|characters)|weak password/.test(message) || code === 'weak_password') {
    return 'Choose a stronger password with at least 8 characters.';
  }
  if (/rate limit|too many requests/.test(message) || code === 'over_request_rate_limit') {
    return 'Too many attempts. Wait a few minutes, then try again.';
  }
  return error?.message || 'Authentication failed. Please try again.';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    formatAuthError,
    getSupabaseConfig,
    isMissingAuthSession,
    isNetworkError,
    isValidApplicantName,
    isValidEmail,
    validateAuthCredentials
  };
}
if (typeof window !== 'undefined') {
  window.GCC_AUTH_UTILS = {
    formatAuthError,
    getSupabaseConfig,
    isMissingAuthSession,
    isNetworkError,
    isValidApplicantName,
    isValidEmail,
    validateAuthCredentials
  };
}
