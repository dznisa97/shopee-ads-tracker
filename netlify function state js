import { getStore } from '@netlify/blobs';

const STATE_STORE = 'ads-tracker-store-state';

export async function handler(event) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Store-Username',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };

  const username = String(
    event.headers['x-store-username'] || event.headers['X-Store-Username'] || ''
  )
    .trim()
    .toLowerCase();

  if (!username) {
    return {
      statusCode: 401,
      headers,
      body: JSON.stringify({ error: 'Belum login. Username toko tidak ditemukan.' }),
    };
  }

  const store = getStore(STATE_STORE);
  const key = `store-${username}`;

  try {
    if (event.httpMethod === 'GET') {
      const data = await store.get(key, { type: 'json' });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, username, data: data || null }) };
    }

    if (event.httpMethod === 'POST') {
      const payload = JSON.parse(event.body || '{}');
      await store.setJSON(key, {
        ...payload,
        _store: username,
        _updatedAt: new Date().toISOString(),
      });
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, username }) };
    }

    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Gagal mengakses cloud.', detail: err.message }),
    };
  }
}
