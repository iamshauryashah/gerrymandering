const endpoint = '/api/house-plans';

export async function houseProfileRequest(state = '', { method = 'GET', revision = null, plan } = {}) {
  const headers = new Headers();
  if (revision) headers.set('If-Match', revision);
  if (plan) headers.set('Content-Type', 'application/json');
  const response = await fetch(state ? `${endpoint}/${encodeURIComponent(state)}` : endpoint, {
    credentials: 'same-origin', cache: 'no-store', method, headers, body: plan && JSON.stringify(plan),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message ?? 'Your U.S. House map is temporarily unavailable.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export function openHouseSignIn() {
  window.dispatchEvent(new CustomEvent('shaurya:auth-open'));
}

export function connectHouseEditor(root, getPlan) {
  const button = root.querySelector('[data-role="add-house-state"]');
  if (!button) return;
  const status = root.querySelector('[data-role="add-house-status"]');
  const view = root.querySelector('[data-role="view-house-state"]');
  let generation = 0;
  window.addEventListener('shaurya:auth-changed', () => {
    generation += 1;
    status.textContent = '';
    view.hidden = true;
  });
  button.addEventListener('click', async () => {
    const current = getPlan();
    if (!current) return;
    const token = generation;
    button.disabled = true;
    status.textContent = 'Checking your U.S. House map…';
    view.hidden = true;
    try {
      const { plans } = await houseProfileRequest();
      if (token !== generation) return;
      const existing = plans.find(plan => plan.state === current.state);
      if (existing && !window.confirm(`Replace your current ${current.name} districts on your U.S. House map?`)) {
        status.textContent = '';
        return;
      }
      await houseProfileRequest(current.state, { method: 'PUT', revision: existing?.revision, plan: current.plan });
      if (token !== generation) return;
      status.textContent = `${current.name} is on your profile’s U.S. House map.`;
      view.href = `/us-house?state=${encodeURIComponent(current.state)}`;
      view.hidden = false;
    } catch (error) {
      if (token !== generation) return;
      status.textContent = error.status === 401 ? 'Sign in, then select Add to U.S. House map again.' : error.message;
      if (error.status === 401) openHouseSignIn();
    } finally {
      button.disabled = false;
    }
  });
}
