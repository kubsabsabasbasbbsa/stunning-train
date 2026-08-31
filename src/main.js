```javascript
const ASSETS = [
  {sym:'BTCUSDT',label:'BTC',name:'Bitcoin',cat:'bluechips'},
  {sym:'ETHUSDT',label:'ETH',name:'Ethereum',cat:'bluechips'},
  {sym:'SOLUSDT',label:'SOL',name:'Solana',cat:'bluechips'},
  {sym:'BNBUSDT',label:'BNB',name:'BNB Chain',cat:'bluechips'},

  {sym:'AVAXUSDT',label:'AVAX',name:'Avalanche',cat:'l1l2'},
  {sym:'SUIUSDT',label:'SUI',name:'Sui',cat:'l1l2'},
  {sym:'NEARUSDT',label:'NEAR',name:'Near',cat:'l1l2'},
  {sym:'APTUSDT',label:'APT',name:'Aptos',cat:'l1l2'},
  {sym:'ARBUSDT',label:'ARB',name:'Arbitrum',cat:'l1l2'},
  {sym:'OPUSDT',label:'OP',name:'Optimism',cat:'l1l2'},
  {sym:'POLUSDT',label:'POL',name:'Polygon',cat:'l1l2'},

  {sym:'LINKUSDT',label:'LINK',name:'Chainlink',cat:'defiai'},
  {sym:'AAVEUSDT',label:'AAVE',name:'Aave',cat:'defiai'},
  {sym:'UNIUSDT',label:'UNI',name:'Uniswap',cat:'defiai'},
  {sym:'RENDERUSDT',label:'RENDER',name:'Render',cat:'defiai'},
  {sym:'FETUSDT',label:'FET',name:'Artificial Superintelligence Alliance',cat:'defiai'},
  {sym:'TAOUSDT',label:'TAO',name:'Bittensor',cat:'defiai'},

  {sym:'PAXGUSDT',label:'GOLD',name:'PAX Gold',cat:'commodities'},

  {sym:'DOGEUSDT',label:'DOGE',name:'Dogecoin',cat:'bigtech'},
  {sym:'XRPUSDT',label:'XRP',name:'XRP',cat:'bigtech'},
  {sym:'ADAUSDT',label:'ADA',name:'Cardano',cat:'bigtech'},
  {sym:'DOTUSDT',label:'DOT',name:'Polkadot',cat:'bigtech'},
  {sym:'LTCUSDT',label:'LTC',name:'Litecoin',cat:'bigtech'},
  {sym:'BCHUSDT',label:'BCH',name:'Bitcoin Cash',cat:'bigtech'},
  {sym:'TRXUSDT',label:'TRX',name:'TRON',cat:'bigtech'},
  {sym:'ETCUSDT',label:'ETC',name:'Ethereum Classic',cat:'bigtech'}
];

const TIMEFRAMES = [
  {tf:'1m',label:'1m'},
  {tf:'5m',label:'5m'},
  {tf:'15m',label:'15m'},
  {tf:'1h',label:'1h'},
  {tf:'4h',label:'4h'},
  {tf:'1d',label:'1D'}
];

const KEY = 'market-pulse-state-v2';

const state = {
  symbol:'BTCUSDT',
  tf:'15m',
  autoRefresh:true,
  timer:null,

  currentPrice:0,
  bidPrice:0,
  askPrice:0,
  lastTradePrice:0,

  quotes:{},

  ws:null,
  wsReconnectTimer:null,
  wsGeneration:0,

  klines:[],
  signal:null,

  paperBalance:10000,
  positions:[],
  botHistory:[],
  marketPrices:{},

  totalFeesPaid:0,

  multiBotActive:false,
  scanning:false
};

const $ = id => document.getElementById(id);

const num = (id, fallback) => {
  const el = $(id);
  if (!el) return fallback;

  const n = Number.parseFloat(el.value);

  return Number.isFinite(n)
    ? n
    : fallback;
};


// ============================================================
// STORAGE
// ============================================================

function loadPersisted() {
  try {
    const s = JSON.parse(
      localStorage.getItem(KEY) || '{}'
    );

    Object.assign(state, {
      paperBalance:10000,
      positions:[],
      botHistory:[],
      totalFeesPaid:0,
      ...s,

      multiBotActive:false,
      scanning:false
    });

  } catch (e) {
    console.warn('Storage load failed:', e);
  }
}

function persist() {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        paperBalance:state.paperBalance,
        positions:state.positions,
        botHistory:state.botHistory,
        totalFeesPaid:state.totalFeesPaid
      })
    );
  } catch (e) {
    console.warn('Storage save failed:', e);
  }
}


// ============================================================
// LOGGING
// ============================================================

function logBot(msg) {
  const box = $('botLog');

  if (!box) return;

  const e = document.createElement('div');

  e.className = 'log-entry';

  e.textContent =
    `[${new Date().toLocaleTimeString('pl-PL')}] ${msg}`;

  box.prepend(e);
}

function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    c => ({
      '&':'&amp;',
      '<':'&lt;',
      '>':'&gt;',
      '"':'&quot;',
      "'":'&#39;'
    }[c])
  );
}


// ============================================================
// BINANCE REST API
// ============================================================

async function api(endpoint, params = {}) {
  const u = new URL(
    '/api/binance',
    location.origin
  );

  u.searchParams.set(
    'endpoint',
    endpoint
  );

  Object.entries(params).forEach(
    ([k,v]) => {
      if (v !== undefined && v !== null) {
        u.searchParams.set(k, v);
      }
    }
  );

  const r = await fetch(u, {
    method:'GET',
    cache:'no-store'
  });

  const text = await r.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      `API returned invalid JSON (${r.status})`
    );
  }

  if (!r.ok) {
    throw new Error(
      data?.msg ||
      data?.error ||
      `API ${r.status}`
    );
  }

  return data;
}

async function fetchKlines(
  symbol,
  interval,
  limit = 500
) {
  return api(
    'klines',
    {
      symbol,
      interval,
      limit
    }
  );
}

async function fetchTicker(symbol) {
  return api(
    'ticker',
    {
      symbol
    }
  );
}

async function fetchTickers() {
  return api('ticker');
}


// ============================================================
// REAL-TIME BID / ASK WEBSOCKET
// ============================================================

function startBookTickerWS() {

  if (state.ws) {
    try {
      state.ws.close();
    } catch {}
  }

  if (state.wsReconnectTimer) {
    clearTimeout(
      state.wsReconnectTimer
    );

    state.wsReconnectTimer = null;
  }

  const generation =
    ++state.wsGeneration;

  const streams = ASSETS
    .map(
      a =>
        `${a.sym.toLowerCase()}@bookTicker`
    )
    .join('/');

  const url =
    `wss://stream.binance.com:9443/stream?streams=${streams}`;

  let ws;

  try {
    ws = new WebSocket(url);
  } catch (e) {
    console.error(
      'WebSocket creation failed:',
      e
    );

    scheduleBookTickerReconnect(
      generation
    );

    return;
  }

  state.ws = ws;

  ws.onopen = () => {

    if (
      generation !==
      state.wsGeneration
    ) {
      return;
    }

    setStatus(
      'live',
      'live • Binance WebSocket'
    );

    logBot(
      '🟢 Binance WebSocket połączony.'
    );
  };

  ws.onmessage = event => {

    if (
      generation !==
      state.wsGeneration
    ) {
      return;
    }

    try {

      const msg =
        JSON.parse(event.data);

      const d =
        msg.data || msg;

      if (!d.s) return;

      const bid =
        Number(d.b);

      const ask =
        Number(d.a);

      if (
        !Number.isFinite(bid) ||
        !Number.isFinite(ask)
      ) {
        return;
      }

      const q =
        state.quotes[d.s] || {};

      q.bid = bid;
      q.ask = ask;
      q.mid = (bid + ask) / 2;

      q.bidQty =
        Number(d.B) || 0;

      q.askQty =
        Number(d.A) || 0;

      q.time = Date.now();

      state.quotes[d.s] = q;

      state.marketPrices[d.s] =
        q.mid;

      if (d.s === state.symbol) {

        state.bidPrice = bid;
        state.askPrice = ask;
        state.currentPrice = q.mid;

        renderLiveQuote();

        checkPositions();
        updatePaperUI();
      }

      updateAssetQuote(d.s);

    } catch (e) {
      console.warn(
        'WebSocket message error:',
        e
      );
    }
  };

  ws.onerror = error => {

    console.warn(
      'Binance WebSocket error:',
      error
    );

    try {
      ws.close();
    } catch {}
  };

  ws.onclose = () => {

    if (
      generation ===
      state.wsGeneration
    ) {
      logBot(
        '🟡 Binance WebSocket rozłączony. Ponawiam...'
      );

      scheduleBookTickerReconnect(
        generation
      );
    }
  };
}

function scheduleBookTickerReconnect(
  generation
) {

  if (
    generation !==
    state.wsGeneration
  ) {
    return;
  }

  if (state.wsReconnectTimer) {
    clearTimeout(
      state.wsReconnectTimer
    );
  }

  setStatus(
    '',
    'reconnecting • Binance WebSocket'
  );

  state.wsReconnectTimer =
    setTimeout(
      () => startBookTickerWS(),
      2000
    );
}


// ============================================================
// LIVE QUOTE UI
// ============================================================

function renderLiveQuote() {

  const q =
    state.quotes[state.symbol];

  if (!q) return;

  state.bidPrice = q.bid;
  state.askPrice = q.ask;
  state.currentPrice = q.mid;

  if ($('curPrice')) {
    $('curPrice').textContent =
      fmtPrice(q.mid);
  }

  if ($('curBid')) {
    $('curBid').textContent =
      fmtPrice(q.bid);
  }

  if ($('curAsk')) {
    $('curAsk').textContent =
      fmtPrice(q.ask);
  }

  if ($('curSpread')) {
    $('curSpread').textContent =
      fmtPrice(
        q.ask - q.bid
      );
  }
}

function updateAssetQuote(symbol) {

  const q =
    state.quotes[symbol];

  if (!q) return;

  const bid =
    $('bid-' + symbol);

  const ask =
    $('ask-' + symbol);

  if (bid) {
    bid.textContent =
      fmtPrice(q.bid);
  }

  if (ask) {
    ask.textContent =
      fmtPrice(q.ask);
  }
}


// ============================================================
// INDICATORS
// ============================================================

function ema(values, period) {

  const out =
    Array(values.length).fill(null);

  const k =
    2 / (period + 1);

  let prev = null;

  for (
    let i = 0;
    i < values.length;
    i++
  ) {

    if (i === period - 1) {

      prev =
        values
          .slice(0, period)
          .reduce(
            (a,b) => a + b,
            0
          ) / period;

      out[i] = prev;

    } else if (i >= period) {

      prev =
        values[i] * k +
        prev * (1 - k);

      out[i] = prev;
    }
  }

  return out;
}

function rsi(
  values,
  period = 14
) {

  const out =
    Array(values.length).fill(null);

  let g = 0;
  let l = 0;

  let ag = null;
  let al = null;

  for (
    let i = 1;
    i < values.length;
    i++
  ) {

    const d =
      values[i] -
      values[i - 1];

    const gain =
      Math.max(d, 0);

    const loss =
      Math.max(-d, 0);

    if (i <= period) {

      g += gain;
      l += loss;

      if (i === period) {

        ag = g / period;
        al = l / period;

        out[i] =
          al === 0
            ? 100
            : 100 -
              100 /
              (1 + ag / al);
      }

    } else {

      ag =
        (ag * (period - 1) +
          gain) / period;

      al =
        (al * (period - 1) +
          loss) / period;

      out[i] =
        al === 0
          ? 100
          : 100 -
            100 /
            (1 + ag / al);
    }
  }

  return out;
}

function macd(values) {

  const a =
    ema(values, 12);

  const b =
    ema(values, 26);

  const line =
    values.map(
      (_,i) =>
        a[i] != null &&
        b[i] != null
          ? a[i] - b[i]
          : null
    );

  const raw =
    line.filter(
      v => v != null
    );

  const sigRaw =
    ema(raw, 9);

  const signal =
    Array(values.length)
      .fill(null);

  const off =
    values.length -
    raw.length;

  sigRaw.forEach(
    (v,i) => {

      if (v != null) {
        signal[
          off + i
        ] = v;
      }
    }
  );

  return {
    macdLine:line,
    signalLine:signal,
    hist:line.map(
      (v,i) =>
        v != null &&
        signal[i] != null
          ? v - signal[i]
          : null
    )
  };
}

function atr(
  klines,
  p = 14
) {

  const tr = [];

  for (
    let i = 0;
    i < klines.length;
    i++
  ) {

    const h =
      +klines[i][2];

    const l =
      +klines[i][3];

    const pc =
      i
        ? +klines[i - 1][4]
        : l;

    tr.push(
      Math.max(
        h - l,
        Math.abs(h - pc),
        Math.abs(l - pc)
      )
    );
  }

  const out =
    Array(klines.length)
      .fill(null);

  let sum = 0;

  for (
    let i = 0;
    i < tr.length;
    i++
  ) {

    if (i < p) {

      sum += tr[i];

      if (i === p - 1) {
        out[i] = sum / p;
      }

    } else {

      out[i] =
        (out[i - 1] * (p - 1) +
          tr[i]) / p;
    }
  }

  return out;
}


// ============================================================
// SIGNAL
// ============================================================

function computeSignalAt(
  i,
  c,
  e20,
  e200,
  ra,
  m
) {

  if (i < 200) {

    return {
      verdict:'HOLD',
      cls:'hold',
      conf:'Minimum 200 świec.'
    };
  }

  const p = c[i];
  const rv = ra[i];
  const e = e200[i];
  const ep =
    e200[Math.max(0, i - 5)];

  const ml =
    m.macdLine[i];

  const sl =
    m.signalLine[i];

  const mp =
    m.macdLine[i - 1];

  const sp =
    m.signalLine[i - 1];

  if (
    !e ||
    rv == null ||
    ml == null ||
    sl == null ||
    mp == null ||
    sp == null
  ) {

    return {
      verdict:'HOLD',
      cls:'hold',
      conf:'Wskaźniki niegotowe.'
    };
  }

  const up =
    p > e &&
    e >= ep;

  const down =
    p < e &&
    e <= ep;

  const cu =
    mp <= sp &&
    ml > sl;

  const cd =
    mp >= sp &&
    ml < sl;

  const mode =
    $('botRsiFilter')?.value ||
    'moderate';

  let rb = true;
  let rs = true;

  if (mode === 'strict') {

    rb =
      rv > 45 &&
      rv < 62;

    rs =
      rv < 55 &&
      rv > 38;

  } else if (mode === 'moderate') {

    rb =
      rv > 30 &&
      rv < 70;

    rs =
      rv > 30 &&
      rv < 70;
  }

  if (
    up &&
    cu &&
    rb
  ) {

    return {
      verdict:'BUY',
      cls:'buy',
      conf:
        `LONG • trend UP • MACD cross • RSI ${rv.toFixed(1)}`
    };
  }

  if (
    down &&
    cd &&
    rs
  ) {

    return {
      verdict:'SELL',
      cls:'sell',
      conf:
        `SHORT • trend DOWN • MACD cross • RSI ${rv.toFixed(1)}`
    };
  }

  return {
    verdict:'HOLD',
    cls:'hold',
    conf:
      `BRAK SYGNAŁU • RSI ${rv.toFixed(1)}`
  };
}


// ============================================================
// CHARTS
// ============================================================

function setupCanvas(c) {

  if (!c) {
    return {
      ctx:null,
      w:0,
      h:0
    };
  }

  const ratio =
    Math.max(
      1,
      devicePixelRatio || 1
    );

  const rect =
    c.getBoundingClientRect();

  const w =
    Math.max(
      10,
      rect.width
    );

  const h =
    Number(
      c.getAttribute('height')
    ) || 100;

  c.width =
    Math.floor(
      w * ratio
    );

  c.height =
    Math.floor(
      h * ratio
    );

  const ctx =
    c.getContext('2d');

  ctx.setTransform(
    ratio,
    0,
    0,
    ratio,
    0,
    0
  );

  return {
    ctx,
    w,
    h
  };
}

function lineChart(
  id,
  arrays,
  colors
) {

  const canvas = $(id);

  if (!canvas) return;

  const {
    ctx,
    w,
    h
  } = setupCanvas(canvas);

  if (!ctx) return;

  ctx.clearRect(
    0,
    0,
    w,
    h
  );

  const vals =
    arrays
      .flat()
      .filter(
        v =>
          v != null &&
          Number.isFinite(v)
      );

  if (!vals.length) return;

  const min =
    Math.min(...vals);

  const max =
    Math.max(...vals);

  const range =
    max - min || 1;

  const p = 8;

  const x =
    i =>
      p +
      (i /
        Math.max(
          1,
          arrays[0].length - 1
        )) *
      (w - 2 * p);

  const y =
    v =>
      p +
      (1 -
        (v - min) / range) *
      (h - 2 * p);

  ctx.strokeStyle =
    '#1A212C';

  for (
    let g = 0;
    g < 4;
    g++
  ) {

    const gy =
      p +
      (h - 2 * p) *
      g / 3;

    ctx.beginPath();
    ctx.moveTo(p, gy);
    ctx.lineTo(w - p, gy);
    ctx.stroke();
  }

  arrays.forEach(
    (arr, ai) => {

      ctx.beginPath();

      ctx.strokeStyle =
        colors[ai];

      ctx.lineWidth =
        ai === 0
          ? 1.8
          : 1.25;

      let started = false;

      arr.forEach(
        (v,i) => {

          if (v == null) return;

          const px = x(i);
          const py = y(v);

          if (!started) {

            ctx.moveTo(
              px,
              py
            );

            started = true;

          } else {

            ctx.lineTo(
              px,
              py
            );
          }
        }
      );

      ctx.stroke();
    }
  );
}

function drawRsi(arr) {

  const canvas =
    $('rsiCanvas');

  if (!canvas) return;

  const {
    ctx,
    w,
    h
  } = setupCanvas(canvas);

  if (!ctx) return;

  ctx.clearRect(
    0,
    0,
    w,
    h
  );

  const p = 6;

  const x =
    i =>
      p +
      i /
      Math.max(
        1,
        arr.length - 1
      ) *
      (w - 2 * p);

  const y =
    v =>
      p +
      (1 - v / 100) *
      (h - 2 * p);

  ctx.fillStyle =
    'rgba(232,93,93,.06)';

  ctx.fillRect(
    p,
    p,
    w - 2 * p,
    y(70) - p
  );

  ctx.fillStyle =
    'rgba(53,196,140,.06)';

  ctx.fillRect(
    p,
    y(30),
    w - 2 * p,
    h - p - y(30)
  );

  ctx.strokeStyle =
    '#232C38';

  ctx.setLineDash([
    3,
    3
  ]);

  [30,50,70].forEach(
    v => {

      ctx.beginPath();

      ctx.moveTo(
        p,
        y(v)
      );

      ctx.lineTo(
        w - p,
        y(v)
      );

      ctx.stroke();
    }
  );

  ctx.setLineDash([]);

  ctx.beginPath();

  ctx.strokeStyle =
    '#D9A441';

  ctx.lineWidth = 1.5;

  let s = false;

  arr.forEach(
    (v,i) => {

      if (v == null) return;

      if (!s) {

        ctx.moveTo(
          x(i),
          y(v)
        );

        s = true;

      } else {

        ctx.lineTo(
          x(i),
          y(v)
        );
      }
    }
  );

  ctx.stroke();
}

function drawMacd(
  hist,
  ml,
  sl
) {

  const canvas =
    $('macdCanvas');

  if (!canvas) return;

  const {
    ctx,
    w,
    h
  } = setupCanvas(canvas);

  if (!ctx) return;

  ctx.clearRect(
    0,
    0,
    w,
    h
  );

  const p = 6;

  const all =
    hist
      .concat(ml, sl)
      .filter(
        v => v != null
      );

  if (!all.length) return;

  const max =
    Math.max(
      ...all.map(
        Math.abs
      ),
      .0001
    );

  const zero =
    p +
    (h - 2 * p) / 2;

  const x =
    i =>
      p +
      i /
      Math.max(
        1,
        hist.length - 1
      ) *
      (w - 2 * p);

  const y =
    v =>
      zero -
      v / max *
      ((h - 2 * p) / 2);

  ctx.strokeStyle =
    '#232C38';

  ctx.beginPath();

  ctx.moveTo(
    p,
    zero
  );

  ctx.lineTo(
    w - p,
    zero
  );

  ctx.stroke();

  const bw =
    Math.max(
      1,
      (w - 2 * p) /
      hist.length *
      .7
    );

  hist.forEach(
    (v,i) => {

      if (v == null) return;

      ctx.fillStyle =
        v >= 0
          ? 'rgba(53,196,140,.6)'
          : 'rgba(232,93,93,.6)';

      const yy =
        y(v);

      ctx.fillRect(
        x(i) - bw / 2,
        Math.min(
          yy,
          zero
        ),
        bw,
        Math.abs(
          yy - zero
        )
      );
    }
  );

  [
    [ml,'#E8ECF1'],
    [sl,'#D9A441']
  ].forEach(
    ([arr,col]) => {

      ctx.beginPath();

      ctx.strokeStyle =
        col;

      ctx.lineWidth = 1.2;

      let s = false;

      arr.forEach(
        (v,i) => {

          if (v == null) return;

          if (!s) {

            ctx.moveTo(
              x(i),
              y(v)
            );

            s = true;

          } else {

            ctx.lineTo(
              x(i),
              y(v)
            );
          }
        }
      );

      ctx.stroke();
    }
  );
}


// ============================================================
// PRICE FORMAT
// ============================================================

function fmtPrice(p) {

  if (
    !Number.isFinite(
      Number(p)
    )
  ) {
    return '—';
  }

  const value =
    Number(p);

  const d =
    value >= 100
      ? 2
      : value >= 1
        ? 4
        : 6;

  return value.toLocaleString(
    'en-US',
    {
      minimumFractionDigits:d,
      maximumFractionDigits:d
    }
  );
}


// ============================================================
// SIGNAL UI
// ============================================================

function renderSignal(sig) {

  if (!$('verdictText')) return;

  $('verdictText').textContent =
    sig.verdict === 'BUY'
      ? 'KUPUJ (LONG)'
      : sig.verdict === 'SELL'
        ? 'SPRZEDAJ (SHORT)'
        : 'CZEKAJ (HOLD)';

  $('verdictText').className =
    `verdict ${sig.cls}`;

  if ($('confText')) {
    $('confText').textContent =
      sig.conf;
  }
}


// ============================================================
// BOT HISTORY
// ============================================================

function updateBotHistoryUI() {

  const tb =
    $('botHistoryRows');

  if (!tb) return;

  if (!state.botHistory.length) {

    tb.innerHTML =
      '<tr><td colspan="5" class="empty-cell">Brak historii</td></tr>';

    return;
  }

  let pnl = 0;
  let w = 0;

  tb.innerHTML = '';

  state.botHistory
    .slice(0,50)
    .forEach(
      h => {

        pnl += h.netPnl;

        if (h.netPnl > 0) {
          w++;
        }

        const tr =
          document.createElement('tr');

        tr.innerHTML = `
          <td>
            <b>${esc(
              h.symbol.replace(
                'USDT',
                ''
              )
            )}</b>
          </td>

          <td class="${
            h.type === 'LONG'
              ? 'bull'
              : 'bear'
          }">
            ${h.type}
          </td>

          <td>
            ${h.fees.toFixed(2)}$
          </td>

          <td>
            ${h.slippage.toFixed(2)}$
          </td>

          <td class="${
            h.netPnl >= 0
              ? 'bull'
              : 'bear'
          }">
            <b>
              ${
                h.netPnl >= 0
                  ? '+'
                  : ''
              }${h.netPnl.toFixed(2)}$
            </b>
          </td>
        `;

        tb.appendChild(tr);
      }
    );

  const wr =
    state.botHistory.length
      ? w /
        state.botHistory.length *
        100
      : 0;

  if ($('botStatWinRate')) {
    $('botStatWinRate').textContent =
      wr.toFixed(1) + '%';
  }

  if ($('botStatTotalPnl')) {

    $('botStatTotalPnl').textContent =
      (pnl >= 0 ? '+' : '') +
      pnl.toFixed(2) +
      ' $';

    $('botStatTotalPnl').className =
      `val ${
        pnl >= 0
          ? 'bull'
          : 'bear'
      }`;
  }
}


// ============================================================
// PAPER TRADING UI
// ============================================================

function updatePaperUI() {

  if ($('paperBalance')) {

    $('paperBalance').textContent =
      state.paperBalance.toLocaleString(
        'en-US',
        {
          minimumFractionDigits:2,
          maximumFractionDigits:2
        }
      ) + ' $';
  }

  if ($('posCount')) {
    $('posCount').textContent =
      state.positions.length;
  }

  if ($('botStatTotalFees')) {

    $('botStatTotalFees').textContent =
      state.totalFeesPaid.toFixed(2) +
      ' $';
  }

  const list =
    $('positionsList');

  if (!list) return;

  if (!state.positions.length) {

    list.innerHTML =
      '<div class="empty-note">Brak aktywnych pozycji</div>';

    return;
  }

  list.innerHTML = '';

  state.positions.forEach(
    pos => {

      const p =
        state.marketPrices[pos.symbol] ||
        pos.entryPrice;

      const raw =
        pos.type === 'LONG'
          ? (p - pos.entryPrice) *
            pos.size
          : (pos.entryPrice - p) *
            pos.size;

      const exitFee =
        p *
        pos.size *
        num('feeRate', .05) /
        100;

      const est =
        raw -
        pos.entryFee -
        exitFee;

      const el =
        document.createElement('div');

      el.className =
        'pos-item';

      el.innerHTML = `
        <div class="pos-header">

          <span class="${
            pos.type === 'LONG'
              ? 'bull'
              : 'bear'
          }">
            ${pos.type}
            ${esc(pos.symbol)}
            ${pos.leverage}x
            ${pos.isAuto ? '🤖' : ''}
          </span>

          <span class="${
            est >= 0
              ? 'bull'
              : 'bear'
          }">
            ${
              est >= 0
                ? '+'
                : ''
            }${est.toFixed(2)}$
          </span>

        </div>

        <div class="pos-details">
          <span>
            Entry ${pos.entryPrice.toFixed(2)}
            • Akt ${p.toFixed(2)}
          </span>
        </div>

        <div class="pos-details">
          <span>
            SL ${pos.slPrice.toFixed(2)}
            • TP ${pos.tpPrice.toFixed(2)}
          </span>
        </div>

        <div class="close-row">
          <button
            class="btn-close"
            data-id="${pos.id}"
            type="button"
          >
            Zamknij
          </button>
        </div>
      `;

      list.appendChild(el);
    }
  );

  list
    .querySelectorAll('.btn-close')
    .forEach(
      b => {

        b.onclick =
          () =>
            closePosition(
              Number(
                b.dataset.id
              )
            );
      }
    );
}


// ============================================================
// TELEGRAM
// ============================================================

async function sendTelegram(text) {

  const chatId =
    $('tgChatId')?.value.trim();

  if (!chatId) {
    return false;
  }

  const r =
    await fetch(
      '/api/telegram',
      {
        method:'POST',
        headers:{
          'content-type':
            'application/json'
        },
        body:JSON.stringify({
          chatId,
          text
        })
      }
    );

  if (!r.ok) {

    const data =
      await r.json()
        .catch(
          () => ({})
        );

    throw new Error(
      data.error ||
      'Telegram error'
    );
  }

  return true;
}

async function testTelegram() {

  const chat =
    $('tgChatId')?.value.trim();

  if (!chat) {
    return alert(
      'Wpisz Chat ID.'
    );
  }

  $('tgStatusLabel').textContent =
    'Testowanie…';

  try {

    await sendTelegram(
      '<b>⚡ Market Pulse</b>\nPołączenie z Telegramem działa.'
    );

    $('tgStatusLabel').textContent =
      'Aktywny';

    $('tgStatusLabel').className =
      'bull';

  } catch (e) {

    $('tgStatusLabel').textContent =
      e.message;

    $('tgStatusLabel').className =
      'bear';
  }
}


// ============================================================
// POSITIONS
// ============================================================

function openPositionForSymbol(
  symbol,
  type,
  customPrice = null,
  customKlines = null,
  isAuto = false
) {

  const margin =
    isAuto
      ? num('botAlloc',500)
      : num('tradeAmount',1000);

  const lev =
    Math.max(
      1,
      Math.round(
        num(
          'tradeLeverage',
          2
        )
      )
    );

  const slM =
    num(
      'tradeSL',
      2
    );

  const tpM =
    num(
      'tradeTP',
      2.5
    );

  const fee =
    num(
      'feeRate',
      .05
    ) / 100;

  const slip =
    num(
      'slippageRate',
      .03
    ) / 100;

  if (
    margin <= 0 ||
    margin > state.paperBalance
  ) {

    return logBot(
      `⚠️ Brak salda na ${symbol}`
    );
  }

  const base =
    customPrice ||
    state.marketPrices[symbol] ||
    state.currentPrice;

  if (!base) return;

  const entry =
    type === 'LONG'
      ? base * (1 + slip)
      : base * (1 - slip);

  const vol =
    margin * lev;

  const qty =
    vol / entry;

  const entryFee =
    vol * fee;

  const ka =
    customKlines ||
    state.klines;

  const a =
    atr(ka);

  const curAtr =
    a.at(-1) ||
    entry * .01;

  const pos = {
    id:
      Date.now() +
      Math.floor(
        Math.random() * 1000
      ),

    symbol,
    type,
    margin,
    leverage:lev,
    size:qty,

    entryPrice:entry,

    slPrice:
      type === 'LONG'
        ? entry - curAtr * slM
        : entry + curAtr * slM,

    tpPrice:
      type === 'LONG'
        ? entry + curAtr * tpM
        : entry - curAtr * tpM,

    entryFee,

    isAuto,

    slippageCost:
      Math.abs(
        entry - base
      ) * qty
  };

  state.paperBalance -=
    margin + entryFee;

  state.totalFeesPaid +=
    entryFee;

  state.positions.push(pos);

  persist();
  updatePaperUI();

  logBot(
    `OTWARTO ${type} ${symbol} @ ${entry.toFixed(2)}$ • fee ${entryFee.toFixed(2)}${isAuto ? ' • AUTO' : ''}`
  );

  sendTelegram(
    `<b>🚀 OTWARTO ${type}</b> ${symbol}\nCena: ${entry.toFixed(2)}$\nMargin: ${margin.toFixed(2)}$\nFee: ${entryFee.toFixed(2)}$`
  ).catch(() => {});
}

function closePosition(id) {

  const i =
    state.positions.findIndex(
      p => p.id === id
    );

  if (i < 0) return;

  const pos =
    state.positions[i];

  const raw =
    state.marketPrices[pos.symbol] ||
    pos.entryPrice;

  const slip =
    num(
      'slippageRate',
      .03
    ) / 100;

  const fee =
    num(
      'feeRate',
      .05
    ) / 100;

  const exit =
    pos.type === 'LONG'
      ? raw * (1 - slip)
      : raw * (1 + slip);

  const exitVol =
    pos.size * exit;

  const exitFee =
    exitVol * fee;

  const rawPnl =
    pos.type === 'LONG'
      ? (exit - pos.entryPrice) *
        pos.size
      : (pos.entryPrice - exit) *
        pos.size;

  const net =
    rawPnl -
    pos.entryFee -
    exitFee;

  state.paperBalance +=
    pos.margin + net;

  state.totalFeesPaid +=
    exitFee;

  state.positions.splice(i,1);

  if (pos.isAuto) {

    state.botHistory.unshift({
      symbol:pos.symbol,
      type:pos.type,

      fees:
        pos.entryFee +
        exitFee,

      slippage:
        pos.slippageCost +
        Math.abs(
          exit - raw
        ) * pos.size,

      netPnl:net
    });
  }

  persist();

  updateBotHistoryUI();
  updatePaperUI();

  logBot(
    `ZAMKNIĘTO ${pos.symbol} • Net PnL ${net.toFixed(2)}$`
  );

  sendTelegram(
    `<b>🏁 ZAMKNIĘTO ${pos.type}</b> ${pos.symbol}\nNet PnL: ${net.toFixed(2)}$`
  ).catch(() => {});
}

function checkPositions() {

  const ids = [];

  state.positions.forEach(
    p => {

      const x =
        state.marketPrices[p.symbol];

      if (!x) return;

      const hit =
        p.type === 'LONG'
          ? (
              x <= p.slPrice ||
              x >= p.tpPrice
            )
          : (
              x >= p.slPrice ||
              x <= p.tpPrice
            );

      if (hit) {
        ids.push(p.id);
      }
    }
  );

  ids.forEach(
    closePosition
  );
}


// ============================================================
// MARKET PRICES
// ============================================================

async function updateMarketPrices() {

  try {

    const tickers =
      await fetchTickers();

    if (!Array.isArray(tickers)) {

      console.error(
        'Binance ticker response:',
        tickers
      );

      throw new Error(
        'Ticker response is not an array'
      );
    }

    const wanted =
      new Set(
        ASSETS.map(
          a => a.sym
        )
      );

    for (const t of tickers) {

      if (
        !wanted.has(
          t.symbol
        )
      ) {
        continue;
      }

      const price =
        Number(
          t.lastPrice
        );

      if (
        Number.isFinite(price)
      ) {

        state.marketPrices[
          t.symbol
        ] = price;
      }

      const el =
        $('chg-' + t.symbol);

      if (el) {

        const pct =
          Number(
            t.priceChangePercent
          );

        if (
          Number.isFinite(pct)
        ) {

          el.textContent =
            (pct >= 0 ? '+' : '') +
            pct.toFixed(2) +
            '%';

          el.className =
            `chg ${
              pct >= 0
                ? 'up'
                : 'down'
            }`;
        }
      }
    }

    // WebSocket BID/ASK ma priorytet
    const q =
      state.quotes[state.symbol];

    if (q) {

      state.bidPrice =
        q.bid;

      state.askPrice =
        q.ask;

      state.currentPrice =
        q.mid;
    }

    checkPositions();
    updatePaperUI();

  } catch (e) {

    console.error(
      'updateMarketPrices() error:',
      e
    );

    logBot(
      '⚠️ Nie udało się odświeżyć listy aktywów.'
    );
  }
}


// ============================================================
// LOAD CURRENT MARKET
// ============================================================

async function loadAll() {

  setStatus(
    '',
    'pobieranie danych…'
  );

  try {

    const [
      klines,
      t
    ] = await Promise.all([
      fetchKlines(
        state.symbol,
        state.tf,
        500
      ),
      fetchTicker(
        state.symbol
      )
    ]);

    if (
      !Array.isArray(klines) ||
      !klines.length
    ) {
      throw new Error(
        'Brak świec Binance'
      );
    }

    if (
      !t ||
      !t.lastPrice
    ) {
      throw new Error(
        'Brak tickera Binance'
      );
    }

    state.klines =
      klines;

    const c =
      klines.map(
        k => +k[4]
      );

    const e20 =
      ema(c,20);

    const e200 =
      ema(c,200);

    const ra =
      rsi(c);

    const m =
      macd(c);

    const asset =
      ASSETS.find(
        a =>
          a.sym ===
          state.symbol
      );

    state.lastTradePrice =
      +t.lastPrice;

    state.marketPrices[
      state.symbol
    ] =
      state.lastTradePrice;

    if ($('curSymName')) {

      $('curSymName').textContent =
        asset
          ? `${asset.label} / ${asset.name}`
          : state.symbol;
    }

    const q =
      state.quotes[
        state.symbol
      ];

    if (q) {

      state.bidPrice =
        q.bid;

      state.askPrice =
        q.ask;

      state.currentPrice =
        q.mid;

    } else {

      state.currentPrice =
        state.lastTradePrice;
    }

    renderLiveQuote();

    const pct =
      Number(
        t.priceChangePercent
      );

    if ($('curChange')) {

      $('curChange').textContent =
        (
          pct >= 0
            ? '▲ +'
            : '▼ '
        ) +
        pct.toFixed(2) +
        '% (24h)';

      $('curChange').className =
        `change ${
          pct >= 0
            ? 'up'
            : 'down'
        }`;
    }

    lineChart(
      'priceCanvas',
      [
        c,
        e20,
        e200
      ],
      [
        '#E8ECF1',
        '#D9A441',
        '#E85D5D'
      ]
    );

    drawRsi(ra);

    drawMacd(
      m.hist,
      m.macdLine,
      m.signalLine
    );

    if ($('rsiVal')) {

      $('rsiVal').textContent =
        ra.at(-1)?.toFixed(1) ||
        '—';
    }

    if ($('macdVal')) {

      $('macdVal').textContent =
        m.hist.at(-1) == null
          ? '—'
          :
            (
              m.hist.at(-1) >= 0
                ? '+'
                : ''
            ) +
            m.hist.at(-1)
              .toFixed(4);
    }

    state.signal =
      computeSignalAt(
        c.length - 1,
        c,
        e20,
        e200,
        ra,
        m
      );

    renderSignal(
      state.signal
    );

    setStatus(
      'live',
      'połączono • Binance'
    );

  } catch (e) {

    console.error(
      'loadAll() error:',
      e
    );

    setStatus(
      'err',
      'brak danych rynkowych'
    );
  }

  await updateMarketPrices();

  if (
    state.multiBotActive
  ) {
    runMultiCoinAutoTrader();
  }
}


// ============================================================
// STATUS
// ============================================================

function setStatus(
  mode,
  text
) {

  if ($('statusDot')) {

    $('statusDot').className =
      'dot' +
      (
        mode === 'live'
          ? ' live'
          : mode === 'err'
            ? ' err'
            : ''
      );
  }

  if ($('statusText')) {
    $('statusText').textContent =
      text;
  }
}


// ============================================================
// MULTI COIN AUTO TRADER
// ============================================================

async function runMultiCoinAutoTrader() {

  if (
    !state.multiBotActive ||
    state.scanning
  ) {
    return;
  }

  state.scanning = true;

  try {

    const max =
      Math.max(
        1,
        Math.min(
          15,
          Math.round(
            num(
              'botMaxPos',
              5
            )
          )
        )
      );

    const mtf =
      $('botMtfMode')?.value ===
      'enabled';

    if ($('botStatMarkets')) {

      $('botStatMarkets').textContent =
        `${ASSETS.length} / ${ASSETS.length}`;
    }

    for (
      const a of ASSETS
    ) {

      if (
        !state.multiBotActive
      ) {
        break;
      }

      if (
        state.positions.filter(
          p => p.isAuto
        ).length >= max
      ) {
        break;
      }

      if (
        state.positions.some(
          p =>
            p.symbol ===
            a.sym
        )
      ) {
        continue;
      }

      try {

        const k15 =
          await fetchKlines(
            a.sym,
            mtf
              ? '15m'
              : state.tf,
            220
          );

        const c =
          k15.map(
            k => +k[4]
          );

        const sig =
          computeSignalAt(
            c.length - 1,
            c,
            ema(c,20),
            ema(c,200),
            rsi(c),
            macd(c)
          );

        if (mtf) {

          const k1 =
            await fetchKlines(
              a.sym,
              '1h',
              220
            );

          const c1 =
            k1.map(
              k => +k[4]
            );

          const e1 =
            ema(
              c1,
              200
            ).at(-1);

          if (
            sig.verdict === 'BUY' &&
            c1.at(-1) > e1
          ) {

            openPositionForSymbol(
              a.sym,
              'LONG',
              c.at(-1),
              k15,
              true
            );

          } else if (
            sig.verdict === 'SELL' &&
            c1.at(-1) < e1
          ) {

            openPositionForSymbol(
              a.sym,
              'SHORT',
              c.at(-1),
              k15,
              true
            );
          }

        } else {

          if (
            sig.verdict ===
            'BUY'
          ) {

            openPositionForSymbol(
              a.sym,
              'LONG',
              c.at(-1),
              k15,
              true
            );
          }

          if (
            sig.verdict ===
            'SELL'
          ) {

            openPositionForSymbol(
              a.sym,
              'SHORT',
              c.at(-1),
              k15,
              true
            );
          }
        }

      } catch (e) {
        console.warn(
          `Auto trader ${a.sym}:`,
          e
        );

        continue;
      }
    }

  } finally {

    state.scanning =
      false;
  }
}


// ============================================================
// BACKTEST
// ============================================================

function runBacktest() {

  if (
    state.klines.length <
    220
  ) {

    if ($('backtestResults')) {

      $('backtestResults').textContent =
        'Za mało danych.';
    }

    return;
  }

  const c =
    state.klines.map(
      k => +k[4]
    );

  const e20 =
    ema(c,20);

  const e200 =
    ema(c,200);

  const ra =
    rsi(c);

  const m =
    macd(c);

  const aa =
    atr(
      state.klines
    );

  const slM =
    num(
      'tradeSL',
      2
    );

  const tpM =
    num(
      'tradeTP',
      2.5
    );

  const fee =
    num(
      'feeRate',
      .05
    ) / 100;

  const slip =
    num(
      'slippageRate',
      .03
    ) / 100;

  let trades = 0;
  let wins = 0;
  let net = 0;
  let fees = 0;

  for (
    let i = 200;
    i < c.length - 1;
    i++
  ) {

    const s =
      computeSignalAt(
        i,
        c,
        e20,
        e200,
        ra,
        m
      );

    if (
      s.verdict ===
      'HOLD'
    ) {
      continue;
    }

    const type =
      s.verdict === 'BUY'
        ? 'LONG'
        : 'SHORT';

    const entry =
      type === 'LONG'
        ? c[i] * (1 + slip)
        : c[i] * (1 - slip);

    const a =
      aa[i] ||
      entry * .01;

    const sl =
      type === 'LONG'
        ? entry - a * slM
        : entry + a * slM;

    const tp =
      type === 'LONG'
        ? entry + a * tpM
        : entry - a * tpM;

    for (
      let j = i + 1;
      j < c.length;
      j++
    ) {

      const hi =
        +state.klines[j][2];

      const lo =
        +state.klines[j][3];

      let exit = null;

      if (
        type === 'LONG'
      ) {

        if (lo <= sl) {

          exit =
            sl * (1 - slip);

        } else if (hi >= tp) {

          exit =
            tp * (1 - slip);

          wins++;
        }

      } else {

        if (hi >= sl) {

          exit =
            sl * (1 + slip);

        } else if (lo <= tp) {

          exit =
            tp * (1 + slip);

          wins++;
        }
      }

      if (
        exit != null
      ) {

        trades++;

        const r =
          type === 'LONG'
            ? (exit - entry) /
              entry
            : (entry - exit) /
              entry;

        const fc =
          fee * 2;

        net +=
          r - fc;

        fees += fc;

        i = j;

        break;
      }
    }
  }

  const wr =
    trades
      ? wins / trades * 100
      : 0;

  if ($('backtestResults')) {

    $('backtestResults').innerHTML = `
      <div>
        <b>Wynik:</b>
      </div>

      <div>
        Transakcje:
        <b>${trades}</b>
      </div>

      <div>
        Win rate:
        <b class="${
          wr >= 45
            ? 'bull'
            : 'bear'
        }">
          ${wr.toFixed(1)}%
        </b>
      </div>

      <div>
        Fees:
        <b class="gold">
          ${(fees * 100).toFixed(2)}%
        </b>
      </div>

      <div>
        Net PnL:
        <b class="${
          net >= 0
            ? 'bull'
            : 'bear'
        }">
          ${(net * 100).toFixed(2)}%
        </b>
      </div>
    `;
  }
}


// ============================================================
// ASSET LISTS
// ============================================================

function buildLists() {

  const cats = [
    'bluechips',
    'l1l2',
    'defiai',
    'commodities',
    'bigtech'
  ];

  cats.forEach(
    cat => {

      const box =
        $('cat-' + cat);

      if (!box) return;

      ASSETS
        .filter(
          a => a.cat === cat
        )
        .forEach(
          a => {

            const b =
              document.createElement(
                'button'
              );

            b.className =
              `sym-btn ${
                a.sym ===
                state.symbol
                  ? 'active'
                  : ''
              }`;

            b.id =
              'sym-' +
              a.sym;

            b.innerHTML = `
              <span>
                ${a.label}
                <small>
                  (${a.name})
                </small>
              </span>

              <span
                class="chg"
                id="chg-${a.sym}"
              >
                …
              </span>
            `;

            b.onclick =
              () => {

                state.symbol =
                  a.sym;

                refreshActiveStates();

                loadAll();
              };

            box.appendChild(b);
          }
        );
    }
  );

  const row =
    $('tfRow');

  if (!row) return;

  TIMEFRAMES.forEach(
    t => {

      const b =
        document.createElement(
          'button'
        );

      b.className =
        `tf-btn ${
          t.tf === state.tf
            ? 'active'
            : ''
        }`;

      b.textContent =
        t.label;

      b.onclick =
        () => {

          state.tf =
            t.tf;

          refreshActiveStates();

          loadAll();
        };

      row.appendChild(b);
    }
  );
}

function refreshActiveStates() {

  document
    .querySelectorAll(
      '.sym-btn'
    )
    .forEach(
      b =>
        b.classList.toggle(
          'active',
          b.id ===
          'sym-' +
          state.symbol
        )
    );

  document
    .querySelectorAll(
      '.tf-btn'
    )
    .forEach(
      (b,i) =>
        b.classList.toggle(
          'active',
          TIMEFRAMES[i]?.tf ===
          state.tf
        )
    );
}


// ============================================================
// AUTO REFRESH
// ============================================================

function schedule() {

  if (state.timer) {

    clearInterval(
      state.timer
    );
  }

  if (
    state.autoRefresh
  ) {

    state.timer =
      setInterval(
        loadAll,
        15000
      );
  }
}


// ============================================================
// INITIALIZATION
// ============================================================

loadPersisted();

buildLists();

updatePaperUI();

updateBotHistoryUI();

if ($('btnBuy')) {

  $('btnBuy').onclick =
    () =>
      openPositionForSymbol(
        state.symbol,
        'LONG'
      );
}

if ($('btnSell')) {

  $('btnSell').onclick =
    () =>
      openPositionForSymbol(
        state.symbol,
        'SHORT'
      );
}

if ($('btnQuickTrade')) {

  $('btnQuickTrade').onclick =
    () => {

      if (
        state.signal &&
        state.signal.verdict !==
        'HOLD'
      ) {

        openPositionForSymbol(
          state.symbol,
          state.signal.verdict ===
            'BUY'
            ? 'LONG'
            : 'SHORT'
        );

      } else {

        alert(
          'Brak sygnału.'
        );
      }
    };
}

if ($('btnRunBacktest')) {

  $('btnRunBacktest').onclick =
    runBacktest;
}

if ($('btnTgTest')) {

  $('btnTgTest').onclick =
    testTelegram;
}

if ($('multiBotSwitch')) {

  $('multiBotSwitch').onclick =
    () => {

      state.multiBotActive =
        !state.multiBotActive;

      $('multiBotSwitch')
        .classList.toggle(
          'on',
          state.multiBotActive
        );

      if ($('botStatusBadge')) {

        $('botStatusBadge').textContent =
          state.multiBotActive
            ? 'STATUS: AKTYWNY'
            : 'STATUS: WYŁĄCZONY';

        $('botStatusBadge').className =
          state.multiBotActive
            ? 'bull'
            : 'bear';
      }

      logBot(
        state.multiBotActive
          ? 'Uruchomiono auto-tradera.'
          : 'Zatrzymano auto-tradera.'
      );

      if (
        state.multiBotActive
      ) {

        runMultiCoinAutoTrader();
      }
    };
}

if ($('autoToggle')) {

  $('autoToggle').onclick =
    () => {

      state.autoRefresh =
        !state.autoRefresh;

      if ($('autoSwitch')) {

        $('autoSwitch')
          .classList.toggle(
            'on',
            state.autoRefresh
          );
      }

      schedule();
    };
}

setInterval(
  () => {

    if ($('clock')) {

      $('clock').textContent =
        new Date()
          .toLocaleTimeString(
            'pl-PL'
          );
    }
  },
  1000
);

window.addEventListener(
  'resize',
  () => {

    clearTimeout(
      window.__rp
    );

    window.__rp =
      setTimeout(
        loadAll,
        250
      );
  }
);


// START
loadAll();

schedule();

startBookTickerWS();
```
