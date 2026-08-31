export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return res.status(503).json({ error: 'TELEGRAM_BOT_TOKEN is not configured on Vercel' });
  const { chatId, text } = req.body || {};
  if (!chatId || !text) return res.status(400).json({ error: 'chatId and text are required' });
  if (String(text).length > 3900) return res.status(400).json({ error: 'Message too long' });
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: String(chatId), text: String(text), parse_mode: 'HTML' })
    });
    const data = await r.json();
    return res.status(r.ok ? 200 : r.status).json(data);
  } catch {
    return res.status(502).json({ error: 'Telegram upstream unavailable' });
  }
}
