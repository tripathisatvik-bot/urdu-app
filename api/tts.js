// Backup voice for devices with no Urdu voice installed.
// Uses Google Translate's UNOFFICIAL speech endpoint: it has no guarantee and may stop working.
export default async function handler(req, res) {
  const q = new URL(req.url, 'http://x').searchParams.get('q') || '';
  if (!q || q.length > 200) { res.statusCode = 400; return res.end('text must be 1-200 characters'); }
  try {
    const r = await fetch('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ur&q=' + encodeURIComponent(q),
      { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { res.statusCode = 502; return res.end('voice service refused'); }
    res.setHeader('content-type', 'audio/mpeg');
    res.setHeader('cache-control', 'public, max-age=604800');
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch { res.statusCode = 502; res.end('voice service unreachable'); }
}
