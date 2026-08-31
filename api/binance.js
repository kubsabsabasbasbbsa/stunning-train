const BASE = 'https://api.binance.com';

const ALLOWED_ENDPOINTS = new Set([
  'klines',
  'ticker',
  'bookTicker'
]);

const ALLOWED_INTERVALS = new Set([
  '1m',
  '5m',
  '15m',
  '1h',
  '4h',
  '1d'
]);

const SYMBOL_RE = /^[A-Z0-9]{5,20}$/;

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      return res.status(405).json({
        error: 'Method not allowed'
      });
    }

    const query = req.query || {};

    const endpoint = String(query.endpoint || 'ticker');
    const symbol = query.symbol
      ? String(query.symbol).toUpperCase()
      : null;

    const interval = query.interval
      ? String(query.interval)
      : null;

    const limitRaw = query.limit
      ? String(query.limit)
      : '500';

    if (!ALLOWED_ENDPOINTS.has(endpoint)) {
      return res.status(400).json({
        error: 'Unsupported endpoint'
      });
    }

    if (symbol && !SYMBOL_RE.test(symbol)) {
      return res.status(400).json({
        error: 'Invalid symbol'
      });
    }

    let url;

    // -----------------------------
    // KLINES
    // -----------------------------
    if (endpoint === 'klines') {
      if (!symbol) {
        return res.status(400).json({
          error: 'symbol is required'
        });
      }

      if (!interval || !ALLOWED_INTERVALS.has(interval)) {
        return res.status(400).json({
          error: 'Invalid interval'
        });
      }

      let limit = Number.parseInt(limitRaw, 10);

      if (!Number.isFinite(limit)) {
        limit = 500;
      }

      limit = Math.max(50, Math.min(limit, 1000));

      url = new URL('/api/v3/klines', BASE);

      url.searchParams.set('symbol', symbol);
      url.searchParams.set('interval', interval);
      url.searchParams.set('limit', String(limit));
    }

    // -----------------------------
    // 24H TICKER
    // -----------------------------
    else if (endpoint === 'ticker') {
      url = new URL('/api/v3/ticker/24hr', BASE);

      if (symbol) {
        url.searchParams.set('symbol', symbol);
      }
    }

    // -----------------------------
    // BEST BID / ASK
    // -----------------------------
    else if (endpoint === 'bookTicker') {
      url = new URL('/api/v3/ticker/bookTicker', BASE);

      if (symbol) {
        url.searchParams.set('symbol', symbol);
      }
    }

    // -----------------------------
    // FETCH BINANCE
    // -----------------------------
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'application/json'
      }
    });

    const text = await response.text();

    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate'
    );

    res.setHeader(
      'Content-Type',
      'application/json'
    );

    return res.status(response.status).send(text);

  } catch (error) {
    console.error('Binance API error:', error);

    return res.status(500).json({
      error: 'Internal Binance proxy error',
      message: error?.message || 'Unknown error'
    });
  }
}