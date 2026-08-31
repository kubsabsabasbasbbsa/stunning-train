```javascript
const BASE = 'https://api.binance.com';

const ALLOWED = new Set([
  'klines',
  'ticker',
  'bookTicker'
]);

const INTERVALS = new Set([
  '1m',
  '5m',
  '15m',
  '1h',
  '4h',
  '1d'
]);

const SYMBOL_RE = /^[A-Z0-9]{5,20}$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  const {
    endpoint = 'ticker',
    symbol,
    interval,
    limit = '500'
  } = req.query || {};

  if (!ALLOWED.has(endpoint)) {
    return res.status(400).json({
      error: 'Unsupported endpoint'
    });
  }

  if (symbol && !SYMBOL_RE.test(symbol)) {
    return res.status(400).json({
      error: 'Invalid symbol'
    });
  }

  try {
    if (endpoint === 'klines') {
      if (!symbol || !INTERVALS.has(interval)) {
        return res.status(400).json({
          error: 'symbol and valid interval are required'
        });
      }

      const parsedLimit = Number.parseInt(limit, 10);
      const n = Math.min(
        Math.max(
          Number.isFinite(parsedLimit) ? parsedLimit : 500,
          50
        ),
        1000
      );

      const url = new URL('/api/v3/klines', BASE);

      url.searchParams.set('symbol', symbol);
      url.searchParams.set('interval', interval);
      url.searchParams.set('limit', String(n));

      return proxy(url, res);
    }

    if (endpoint === 'ticker') {
      const url = new URL('/api/v3/ticker/24hr', BASE);

      if (symbol) {
        url.searchParams.set('symbol', symbol);
      }

      return proxy(url, res);
    }

    if (endpoint === 'bookTicker') {
      const url = new URL('/api/v3/ticker/bookTicker', BASE);

      if (symbol) {
        url.searchParams.set('symbol', symbol);
      }

      return proxy(url, res);
    }

    return res.status(400).json({
      error: 'Unsupported endpoint'
    });

  } catch (error) {
    console.error('Binance API error:', error);

    return res.status(502).json({
      error: 'Binance upstream unavailable',
      message: error?.message || 'Unknown error'
    });
  }
}

async function proxy(url, res) {
  try {
    const upstream = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json'
      }
    });

    const text = await upstream.text();

    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate'
    );

    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') ||
      'application/json'
    );

    return res
      .status(upstream.status)
      .send(text);

  } catch (error) {
    console.error('Binance upstream fetch error:', error);

    return res.status(502).json({
      error: 'Binance upstream unavailable'
    });
  }
}
```
