export async function handler(event) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Store-Username',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const screenshots = Array.isArray(body.screenshots) ? body.screenshots : [];

    if (screenshots.length === 0) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'Tidak ada screenshot yang dikirim.' }) };
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({
          error: 'ANTHROPIC_API_KEY belum diatur di Environment Variables Netlify.',
        }),
      };
    }

    const contentBlocks = [];
    const periodOrder = screenshots.map((s) => s.period);

    screenshots.forEach((shot) => {
      contentBlocks.push({
        type: 'text',
        text: `Screenshot untuk periode key "${shot.period}":`,
      });
      contentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: shot.mediaType || 'image/png',
          data: shot.base64,
        },
      });
    });

    contentBlocks.push({
      type: 'text',
      text: `Ekstrak angka metrik iklan Shopee dari setiap screenshot di atas ke dalam JSON murni tanpa markdown/backtick dengan struktur:
{
  "p1": { "spend": "", "omzet": "", "roas": "", "clicks": "", "orders": "" },
  "p2": { "spend": "", "omzet": "", "roas": "", "clicks": "", "orders": "" },
  "p3": { "spend": "", "omzet": "", "roas": "", "clicks": "", "orders": "" },
  "p4": { "spend": "", "omzet": "", "roas": "", "clicks": "", "orders": "" }
}
Isi hanya key periode yang dilampirkan (${periodOrder.join(', ')}). Gunakan angka polos (tanpa "Rp" atau titik ribuan, gunakan titik desimal untuk ROAS). Jika angka tidak terlihat, biarkan kosong "".`,
    });

    const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        messages: [{ role: 'user', content: contentBlocks }],
      }),
    });

    const aiJson = await aiRes.json();
    if (!aiRes.ok) {
      throw new Error(aiJson.error?.message || 'Gagal memproses gambar di AI');
    }

    const rawText = (aiJson.content || [])
      .map((c) => (c.type === 'text' ? c.text : ''))
      .join('')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '');

    const parsed = JSON.parse(rawText);

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ ok: true, results: parsed }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Gagal membaca screenshot.', detail: err.message }),
    };
  }
}
