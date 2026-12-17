import { getStore } from '@netlify/blobs';
import crypto from 'crypto';

const USERS_STORE = 'shopee-store-users';

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, record) {
  const hash = hashPassword(password, record.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(record.hash, 'hex'));
}

function normalizeUsername(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
}

export async function handler(event) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const action = body.action || 'login';
    const username = normalizeUsername(body.username);
    const storeName = String(body.storeName || username).trim();

    if (!username || username.length < 3) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Username toko minimal 3 karakter (huruf/angka/titik/strip).' }),
      };
    }

    const store = getStore(USERS_STORE);
    const existing = await store.get(username, { type: 'json' });

    if (action === 'register') {
      const password = String(body.password || '');
      if (existing) {
        return { statusCode: 409, headers, body: JSON.stringify({ error: 'Username toko sudah terdaftar. Silakan login.' }) };
      }
      if (password.length < 6) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Password toko minimal 6 karakter.' }) };
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(password, salt);
      await store.setJSON(username, {
        username,
        storeName,
        salt,
        hash,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ ok: true, username, storeName }),
      };
    }

    if (!existing) {
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Toko belum terdaftar. Silakan daftar dulu.' }) };
    }

    if (action === 'login') {
      const password = String(body.password || '');
      if (!verifyPassword(password, existing)) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Password toko salah.' }) };
      }
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ ok: true, username: existing.username, storeName: existing.storeName }),
      };
    }

    if (action === 'change_password') {
      const oldPassword = String(body.oldPassword || '');
      const newPassword = String(body.newPassword || '');
      if (!verifyPassword(oldPassword, existing)) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Password lama salah.' }) };
      }
      if (newPassword.length < 6) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Password baru minimal 6 karakter.' }) };
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(newPassword, salt);
      await store.setJSON(username, {
        ...existing,
        salt,
        hash,
        updatedAt: new Date().toISOString(),
      });

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ ok: true, message: 'Password toko berhasil diperbarui.' }),
      };
    }

    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Action tidak dikenali.' }) };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Terjadi kesalahan server.', detail: err.message }),
    };
  }
}
