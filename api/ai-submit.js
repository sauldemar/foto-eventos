// api/ai-submit.js
// Manda la foto a fal.ai DOS veces (dos estilos) y guarda ambos request_id.
// Version 1 -> columnas ai_*   (figuras de bloques)
// Version 2 -> columnas ai2_*  (acuarela de boda)

const SUPABASE_URL = 'https://egvtxhtfgkwfyirklkbn.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVndnR4aHRmZ2t3Znlpcmtsa2JuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxNDM4NTksImV4cCI6MjA5NDcxOTg1OX0.kQ5q1nKAQ847Pm_7jsZ9-NVGKg3xRoqGpUC-PasQqQc';
const BUCKET = 'fotos-eventos';

const PROMPT_1 = `Transform the people into glossy plastic toy minifigures: cylindrical heads with simple printed dot eyes and smile lines, blocky rectangular torsos, C-shaped claw hands, studded plastic surfaces with visible molding seams, bright primary plastic colors, soft studio product photography lighting with glossy highlights. Preserve each person's hair color, clothing colors and relative positions. Plain solid white background.

Keep the exact same number of people in the same positions and poses. Preserve each person's recognizable features, hairstyle, hair color, skin tone, gender, and the colors and style of their clothing. Keep the plain white background.`;

const PROMPT_2 = `Transform the people into a delicate wedding watercolor illustration: soft translucent washes, visible paper texture, loose expressive brush edges that fade at the borders, muted romantic palette of blush, sage and warm gold, fine ink line accents on facial features. Preserve each person's hairstyle, hair color and clothing shapes. Plain solid white background.

Keep the exact same number of people in the same positions and poses. Preserve each person's recognizable features, hairstyle, hair color, skin tone, gender, and the colors and style of their clothing. Keep the plain white background.`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // .trim() elimina espacios y saltos de linea invisibles de la clave
  const FAL_KEY = (process.env.FAL_KEY || '').trim();
  if (!FAL_KEY) return res.status(500).json({ error: 'Falta FAL_KEY en Vercel' });

  try {
    const { fotoId, storagePath } = req.body || {};
    if (!fotoId || !storagePath) {
      return res.status(400).json({ error: 'Falta fotoId o storagePath' });
    }

    const imageUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodeURI(storagePath)}`;

    // Mandar los dos estilos al mismo tiempo
    const [r1, r2] = await Promise.all([
      enviarAFal(FAL_KEY, PROMPT_1, imageUrl),
      enviarAFal(FAL_KEY, PROMPT_2, imageUrl)
    ]);

    const campos = {};
    if (r1.ok) { campos.ai_request_id = r1.id; campos.ai_status = 'processing'; }
    else { campos.ai_status = 'failed'; campos.ai_error = r1.error; }
    if (r2.ok) { campos.ai2_request_id = r2.id; campos.ai2_status = 'processing'; }
    else { campos.ai2_status = 'failed'; campos.ai2_error = r2.error; }

    await updateFoto(fotoId, campos);

    return res.status(200).json({ ok: r1.ok || r2.ok, v1: r1, v2: r2 });

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function enviarAFal(FAL_KEY, prompt, imageUrl) {
  try {
    const falRes = await fetch('https://queue.fal.run/fal-ai/nano-banana-2/edit', {
      method: 'POST',
      headers: { 'Authorization': `Key ${FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: prompt,
        image_urls: [imageUrl],
        num_images: 1,
        output_resolution: '1K'
      })
    });
    const data = await falRes.json();
    if (!falRes.ok || !data.request_id) {
      return { ok: false, error: JSON.stringify(data).slice(0, 400) };
    }
    return { ok: true, id: data.request_id };
  } catch (e) {
    return { ok: false, error: e.message };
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
