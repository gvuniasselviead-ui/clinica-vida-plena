/**
 * Lógica Unificada (Desktop & Mobile) - Clínica Popular Vida Plena
 * - Detecção automática de dispositivo + alternância manual
 * - Integração com API REST (/api/*) no Cloudflare Pages Functions + D1
 * - Fila de sincronização offline (localStorage) para unidades com conexão instável (Norte / Leste)
 */

const STORAGE_KEYS = {
  VIEW_MODE: 'vp_view_mode',
  USER: 'vp_usuario',
  TOKEN: 'vp_token_bearer',
  UNIDADE: 'vp_unidade_id',
  OFFLINE_QUEUE: 'vp_offline_queue',
};

export const AppState = {
  usuario: JSON.parse(localStorage.getItem(STORAGE_KEYS.USER) || 'null'),
  unidadeId: localStorage.getItem(STORAGE_KEYS.UNIDADE) || '1',
  online: navigator.onLine,
};

export function isMobileDevice() {
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const isSmallScreen = window.matchMedia('(max-width: 768px)').matches;
  return isMobileUA || isSmallScreen;
}

export function getCurrentViewMode() {
  return window.location.pathname.includes('mobile.html') ? 'mobile' : 'desktop';
}

export function toggleViewMode() {
  const current = getCurrentViewMode();
  const next = current === 'mobile' ? 'desktop' : 'mobile';
  localStorage.setItem(STORAGE_KEYS.VIEW_MODE, next);
  window.location.href = next === 'mobile' ? '/mobile.html' : '/desktop.html';
}

export function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.OFFLINE_QUEUE) || '[]');
  } catch {
    return [];
  }
}

function saveOfflineQueue(queue) {
  localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(queue));
  updateSyncBadge();
}

export function enqueueOfflineOperation(endpoint, method, body) {
  const queue = getOfflineQueue();
  queue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    endpoint,
    method,
    body,
    createdAt: new Date().toISOString(),
  });
  saveOfflineQueue(queue);
}

export async function syncOfflineQueue() {
  const queue = getOfflineQueue();
  if (!queue.length || !navigator.onLine) return { synced: 0, remaining: queue.length };

  const remaining = [];
  let synced = 0;

  for (const item of queue) {
    try {
      const res = await fetch(item.endpoint, {
        method: item.method,
        headers: buildAuthHeaders(),
        credentials: 'include',
        body: item.body ? JSON.stringify(item.body) : undefined,
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        synced += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
  return { synced, remaining: remaining.length };
}

function buildAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function apiFetch(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const bodyObj = options.body ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body) : null;

  try {
    const response = await fetch(endpoint, {
      ...options,
      method,
      headers: { ...buildAuthHeaders(), ...(options.headers || {}) },
      credentials: 'include',
      body: bodyObj ? JSON.stringify(bodyObj) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || `Erro HTTP ${response.status}`);
      err.status = response.status;
      err.data = data;
      throw err;
    }
    return data;
  } catch (err) {
    if (!err.status && method !== 'GET') {
      enqueueOfflineOperation(endpoint, method, bodyObj);
      return { offline_queued: true, message: 'Sem conexão. Operação salva na fila local para sincronização.' };
    }
    throw err;
  }
}

export async function login(email, senha) {
  const data = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email, senha },
  });
  if (data.token) localStorage.setItem(STORAGE_KEYS.TOKEN, data.token);
  if (data.usuario) {
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(data.usuario));
    AppState.usuario = data.usuario;
  }
  return data.usuario;
}

export async function logout() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
  localStorage.removeItem(STORAGE_KEYS.TOKEN);
  localStorage.removeItem(STORAGE_KEYS.USER);
  AppState.usuario = null;
}

function updateSyncBadge() {
  const badge = document.getElementById('vp-sync-badge');
  if (!badge) return;
  const count = getOfflineQueue().length;
  if (count > 0) {
    badge.hidden = false;
    badge.textContent = `Pendentes: ${count}`;
  } else {
    badge.hidden = true;
  }
}

function mountFloatingControls() {
  if (document.getElementById('vp-floating-bar')) return;
  const bar = document.createElement('aside');
  bar.id = 'vp-floating-bar';
  bar.className = 'vp-floating-bar';
  bar.setAttribute('aria-label', 'Controles de visualização e sincronização');

  const current = getCurrentViewMode();
  const nextLabel = current === 'mobile' ? 'Visão Desktop' : 'Visão Mobile';

  bar.innerHTML = `
    <span id="vp-sync-badge" class="vp-sync-badge" hidden aria-live="polite"></span>
    <button type="button" id="vp-toggle-view-btn" aria-label="Alternar visão Mobile / Desktop">
      Alternar para ${nextLabel}
    </button>
  `;
  document.body.appendChild(bar);
  document.getElementById('vp-toggle-view-btn').addEventListener('click', toggleViewMode);
  updateSyncBadge();
}

// Listener de redimensionamento e conexão
window.addEventListener('resize', () => {
  if (localStorage.getItem(STORAGE_KEYS.VIEW_MODE)) return;
  const shouldBeMobile = isMobileDevice();
  const current = getCurrentViewMode();
  if (shouldBeMobile && current !== 'mobile') {
    window.location.replace('/mobile.html');
  } else if (!shouldBeMobile && current !== 'desktop') {
    window.location.replace('/desktop.html');
  }
});

window.addEventListener('online', () => {
  AppState.online = true;
  syncOfflineQueue();
});

window.addEventListener('offline', () => {
  AppState.online = false;
});

document.addEventListener('DOMContentLoaded', () => {
  mountFloatingControls();
  if (navigator.onLine) {
    syncOfflineQueue();
  }
});
