// Fetches the publishers' public RSS feeds (browsers cannot read them directly).
// Only the headline, the publisher's own summary and a link are passed on.
const FEEDS = [
  { source: 'BBC Urdu', urls: ['https://feeds.bbci.co.uk/urdu/rss.xml'] },
  { source: 'DW Urdu', urls: ['https://rss.dw.com/xml/rss-urd-all', 'https://rss.dw.com/rdf/rss-urd-all'] },
  { source: 'Independent Urdu', urls: ['https://www.independenturdu.com/rss.xml'] },
];

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};

async function load({ source, urls }) {
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'RavaanUrduReader/1.0' }, signal: AbortSignal.timeout(7000) });
      if (!r.ok) continue;
      const xml = await r.text();
      const items = (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || []).slice(0, 8).map(x => ({
        source,
        title: tag(x, 'title'),
        summary: tag(x, 'description'),
        link: tag(x, 'link'),
        date: tag(x, 'pubDate') || tag(x, 'dc:date'),
      })).filter(i => i.title && /^https?:\/\//.test(i.link) && /[\u0600-\u06FF]/.test(i.title));
      if (items.length) return { source, items };
    } catch { /* try the next address */ }
  }
  return { source, items: [] };
}

export default async function handler(req, res) {
  const results = await Promise.all(FEEDS.map(load));
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({
    items: results.flatMap(r => r.items),
    failed: results.filter(r => !r.items.length).map(r => r.source),
  }));
}
