const BASE = (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'))
  ? 'http://localhost:5000'
  : '/api';

let csrfToken = null;

async function fetchCsrfToken() {
  try {
    const res = await fetch(`${BASE}/api/config/csrf`, {
      credentials: 'include',
    });
    const data = await res.json();
    csrfToken = data.csrfToken;
  } catch (err) {
    console.warn('Failed to fetch CSRF token:', err);
    csrfToken = null;
  }
}

function authFetch(path, opts = {}) {
  const token = localStorage.getItem('token');
  const isSafeMethod = ['GET', 'HEAD', 'OPTIONS'].includes((opts.method || 'GET').toUpperCase());

  opts.headers = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
    Authorization: token ? `Bearer ${token}` : ''
  };

  // Add CSRF token for state-changing requests
  if (!isSafeMethod && csrfToken) {
    opts.headers['X-CSRF-Token'] = csrfToken;
  }

  // Include credentials for cookie-based CSRF
  opts.credentials = 'include';

  return fetch(`${BASE}${path}`, opts).then(r => {
    // If CSRF token was invalid, refetch and retry once
    if (r.status === 403 && !isSafeMethod) {
      return fetchCsrfToken().then(() => authFetch(path, opts));
    }
    return r.json();
  });
}

// Initialize CSRF token on load
if (typeof window !== 'undefined') {
  fetchCsrfToken();
}

// Make functions globally available (not using ES modules for compatibility)
window.authFetch = authFetch;
window.fetchCsrfToken = fetchCsrfToken;