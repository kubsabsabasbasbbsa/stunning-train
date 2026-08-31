const BASE = 'https://biquote.io';

const ENDPOINTS = new Set([
  'tick',
  'latest',
  'ohlc',
  'active',
  'symbols'
]);

const INTERVALS = new Set([
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '1d'
]);

const SYMBOL_RE = /^[A-Z0-9._-]{2,30}$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  const {
    endpoint = 'tick',
    symbol,
    interval = '15m',
    limit = '500',
    symbols
  } = req.query || {};

  if (!ENDPOINTS.has(endpoint)) {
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
    /*
     * ---------------------------------------------------------
     * SINGLE TICK
     * /api/biquote?endpoint=tick&symbol=XAUUSD
     * ---------------------------------------------------------
     */
    if (endpoint === 'tick') {
      if (!symbol) {
        return res.status(400).json({
          error: 'symbol is required'
        });
      }

      const url = new URL(
        `/api/${encodeURIComponent(symbol)}`,
        BASE
      );

      url.searchParams.set('allowStale', 'true');

      return proxy(url, res);
    }

    /*
     * ---------------------------------------------------------
     * MULTIPLE TICKS
     * /api/biquote?endpoint=latest&symbols=XAUUSD,BTCUSD,ETHUSD
     * ---------------------------------------------------------
     */
    if (endpoint === 'latest') {
      let list = [];

      if (Array.isArray(symbols)) {
        list = symbols;
      } else if (typeof symbols === 'string') {
        list = symbols
          .split(',')
          .map(x => x.trim())
          .filter(Boolean);
      }

      list = list
        .filter(x => SYMBOL_RE.test(x))
        .slice(0, 100);

      if (!list.length) {
        return res.status(400).json({
          error: 'symbols are required'
        });
      }

      const url = new URL('/api/latest', BASE);

      for (const s of list) {
        url.searchParams.append('symbols', s);
      }

      return proxy(url, res);
    }

    /*
     * ---------------------------------------------------------
     * OHLC
     * /api/biquote?endpoint=ohlc&symbol=XAUUSD&interval=15m
     * ---------------------------------------------------------
     */
    if (endpoint === 'ohlc') {
      if (!symbol) {
        return res.status(400).json({
          error: 'symbol is required'
        });
      }

      if (!INTERVALS.has(interval)) {
        return res.status(400).json({
          error: 'Invalid interval'
        });
      }

      const n = Math.min(
        Math.max(
          Number.parseInt(limit, 10) || 500,
          50
        ),
        1000
      );

      const url = new URL(
        `/api/${encodeURIComponent(symbol)}/ohlc`,
        BASE
      );

      url.searchParams.set('interval', interval);
      url.searchParams.set('limit', String(n));

      return proxy(url, res);
    }

    /*
     * ---------------------------------------------------------
     * ACTIVE SYMBOLS
     * ---------------------------------------------------------
     */
    if (endpoint === 'active') {
      const url = new URL('/api/active', BASE);

      return proxy(url, res);
    }

    /*
     * ---------------------------------------------------------
     * SYMBOL CATALOGUE
     * ---------------------------------------------------------
     */
    if (endpoint === 'symbols') {
      const url = new URL('/api/symbols', BASE);

      url.searchParams.set('activeOnly', 'true');

      return proxy(url, res);
    }

    return res.status(400).json({
      error: 'Unsupported endpoint'
    });

  } catch (error) {
    console.error('BiQuote API error:', error);

    return res.status(502).json({
      error: 'BiQuote upstream unavailable',
      details: error?.message || 'Unknown error'
    });
  }
}


/*
 * -------------------------------------------------------------
 * PROXY
 * -------------------------------------------------------------
 */

async function proxy(url, res) {
  try {
    const upstream = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Market-Pulse/1.0'
      }
    });

    const text = await upstream.text();

    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate'
    );

    res.setHeader(
      'Pragma',
      'no-cache'
    );

    res.setHeader(
      'Expires',
      '0'
    );

    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') ||
      'application/json; charset=utf-8'
    );

    return res
      .status(upstream.status)
      .send(text);

  } catch (error) {
    console.error('BiQuote proxy error:', error);

    return res.status(502).json({
      error: 'BiQuote upstream unavailable',
      details: error?.message || 'Unknown error'
    });
  }
}