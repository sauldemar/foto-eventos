// api/ai-check.js
// Revisa las DOS versiones de IA. Si alguna ya termino, la guarda en Supabase.
// Responde: { v1: {status, path}, v2: {status, path} }

const SUPABASE_URL = 'https://egvtxhtfgkwfyirklkbn.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVndnR4aHRmZ2t3Znlpcmtsa2JuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxNDM4NTksImV4cCI6MjA5NDcxOTg1OX0.kQ5q1nKAQ847Pm_7jsZ9-NVGKg3xRoqGpUC-PasQqQc';
const BUCKET = 'fotos-eventos';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const FAL_KEY = (process.env.FAL_KEY || '').trim();
  if (!FAL_KEY) return res.status(500).json({ error: 'Falta FAL_KEY en Vercel' });

  try {
    const { fotoId } = req.body || {};
    if (!fotoId) return res.status(400).json({ error: 'Falta fotoId' });

    const rowRes = await fetch(
      `${SUPABASE_URL}/rest/v1/fotos?id=eq.${fotoId}&select=id,event_id,ai_status,ai_path,ai_request_id,ai2_status,ai2_path,ai2_request_id`,
      { headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` } }
    );
    const rows = await rowRes.json();
    const foto = rows[0];
    if (!foto) return res.status(404).json({ error: 'Foto no encontrada' });

    const [v1, v2] = await Promise.all([
      revisarVersion(FAL_KEY, foto, 'ai', 'bloques'),
      revisarVersion(FAL_KEY, foto, 'ai2', 'acuarela')
    ]);

    return res.status(200).json({ v1, v2 });

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

// prefijo = 'ai' o 'ai2'
async function revisarVersion(FAL_KEY, foto, prefijo, sufijo) {
  const status = foto[prefijo + '_status'];
  const path = foto[prefijo + '_path'];
  const reqId = foto[prefijo + '_request_id'];

  if (status === 'done' && path) return { status: 'done', path };
  if (status === 'failed') return { status: 'failed' };
  if (!reqId) return { status: 'pending' };

  try {
    const st = await fetch(
      `https://queue.fal.run/fal-ai/nano-banana-2/requests/${reqId}/status`,
      { headers: { 'Authorization': `Key ${FAL_KEY}` } }
    );
    const stData = await st.json();
    if (stData.status !== 'COMPLETED') return { status: 'processing' };

    const rr = await fetch(
      `https://queue.fal.run/fal-ai/nano-banana-2/requests/${reqId}`,
      { headers: { 'Authorization': `Key ${FAL_KEY}` } }
    );
    const result = await rr.json();
    const outUrl = result?.images?.[0]?.url;
    if (!outUrl) {
      await updateFoto(foto.id, { [prefijo + '_status']: 'failed', [prefijo + '_error']: 'Sin imagen en respuesta' });
      return { status: 'failed' };
    }

    const img = await fetch(outUrl);
    const buf = Buffer.from(await img.arrayBuffer());
    const aiPath = `${foto.event_id}/ia/${foto.id}_${sufijo}.png`;

    const up = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${encodeURI(aiPath)}`,
      {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'image/png',
          'x-upsert': 'true'
        },
        body: buf
      }
    );
    if (!up.ok) {
      const t = await up.text();
      await updateFoto(foto.id, { [prefijo + '_status']: 'failed', [prefijo + '_error']: t.slice(0, 400) });
      return { status: 'failed' };
    }

    await updateFoto(foto.id, { [prefijo + '_status']: 'done', [prefijo + '_path']: aiPath });
    return { status: 'done', path: aiPath };

  } catch (e) {
    return { status: 'processing' }; // error temporal: se reintenta en la siguiente consulta
  }
}

async function updateFoto(fotoId, fields) {
  await fetch(`${SUPABASE_URL}/rest/v1/fotos?id=eq.${fotoId}`, {
    method: 'PATCH',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal'
    },
    body: JSON.stringify(fields)
  });
}
