// deriv.js - Deriv data provider for Vela (Tradewatch v2)
const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const ALLOWED = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];
const PAGE = 5000;      // Deriv's max candles per request
const MAX_BARS = 50000; // most candles we'll load in one go (change if too slow)

const FALLBACK = [
  'R_10','R_25','R_50','R_75','R_100',
  '1HZ10V','1HZ25V','1HZ50V','1HZ75V','1HZ100V',
  'BOOM300N','BOOM500','BOOM1000','CRASH300N','CRASH500','CRASH1000',
  'JD10','JD25','JD50','JD75','JD100','stpRNG',
  'frxEURUSD','frxGBPUSD','frxUSDJPY','frxAUDUSD','frxUSDCAD','frxUSDCHF',
  'frxXAUUSD','frxXAGUSD','cryBTCUSD','cryETHUSD'
];

// Turns Vela's timeframe ("1h", "15m", "60", "1d") into Deriv seconds
function toGranularity(tf) {
  const s = String(tf).trim().toLowerCase();
    if (s === 'd' || s === 'w') return 86400;
  
  let sec = 60, m;
  if ((m = s.match(/^(\d+)$/))) sec = +m[1] * 60;
  else if ((m = s.match(/^(\d+)(s|m|h|d|w)$/))) {
    sec = +m[1] * { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[m[2]];
  }
  let best = ALLOWED[0];
  for (const g of ALLOWED) if (g <= sec) best = g;
  return best;
}

function groupOf(sym, market) {
  if (/^frx(XAU|XAG|XPD|XPT)/.test(sym) || market === 'commodities') return 'Metals';
  if (/^frx/.test(sym) || market === 'forex') return 'Forex';
  if (/^cry/.test(sym) || market === 'cryptocurrency') return 'Crypto';
  if (market === 'synthetic_index' || /^(R_|1HZ|BOOM|CRASH|JD|stpRNG)/.test(sym)) return 'Synthetic';
  return null;
}

class DerivSocket {
  constructor() {
    this.ws = null;
    this.opening = null;
    this.nextId = 1;
    this.pending = new Map();
    this.streams = new Map();
    this.dead = new Set();
  }

  open() {
    if (this.ws && this.ws.readyState === 1) return Promise.resolve(this.ws);
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      ws.onopen = () => {
        this.ws = ws;
        this.opening = null;
        resolve(ws);
        for (const s of this.streams.values()) this.startStream(s);
      };
      ws.onmessage = (e) => this.onMessage(e);
      ws.onerror = () => { try { ws.close(); } catch (_) {} };
      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        this.opening = null;
        reject(new Error('Deriv connection closed'));
        for (const p of this.pending.values()) p.reject(new Error('Connection closed'));
        this.pending.clear();
        if (this.streams.size) setTimeout(() => this.open().catch(() => {}), 2000);
      };
    });
    return this.opening;
  }

  async request(payload) {
    const ws = await this.open();
    const req_id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(req_id);
        reject(new Error('Deriv request timed out'));
      }, 15000);
      this.pending.set(req_id, {
        resolve: (d) => { clearTimeout(t); resolve(d); },
        reject: (e) => { clearTimeout(t); reject(e); }
      });
      ws.send(JSON.stringify({ ...payload, req_id }));
    });
  }

  startStream(s) {
    s.reqId = this.nextId++;
    s.subId = null;
    this.ws.send(JSON.stringify({
      ticks_history: s.symbol, style: 'candles', granularity: s.gran,
      count: 1, end: 'latest', subscribe: 1, req_id: s.reqId
    }));
  }

  subscribe(symbol, gran, onBar) {
    const key = Symbol('stream');
    const s = { symbol, gran, onBar, reqId: null, subId: null };
    this.streams.set(key, s);
    this.open().then(() => { if (this.streams.has(key) && s.reqId === null) this.startStream(s); }).catch(() => {});
    return () => {
      this.streams.delete(key);
      if (s.subId && this.ws && this.ws.readyState === 1) {
        this.ws.send(JSON.stringify({ forget: s.subId }));
      } else if (s.reqId) {
        this.dead.add(s.reqId);
      }
    };
  }

  onMessage(e) {
    let d;
    try { d = JSON.parse(e.data); } catch (_) { return; }
    const id = d.req_id ?? (d.echo_req && d.echo_req.req_id);

    if (id && this.dead.has(id) && d.subscription) {
      this.dead.delete(id);
      this.ws.send(JSON.stringify({ forget: d.subscription.id }));
      return;
    }

    if (d.msg_type === 'ohlc') {
      const o = d.ohlc;
      for (const s of this.streams.values()) {
        if (s.symbol === o.symbol && s.gran === +o.granularity) {
          if (d.subscription && s.reqId === id) s.subId = d.subscription.id;
          s.onBar({ time: +o.open_time * 1000, open: +o.open, high: +o.high, low: +o.low, close: +o.close });
        }
      }
      return;
    }

    for (const s of this.streams.values()) {
      if (s.reqId === id && d.subscription) s.subId = d.subscription.id;
    }

    const p = this.pending.get(id);
    if (p) {
      this.pending.delete(id);
      if (d.error) p.reject(new Error(d.error.message));
      else p.resolve(d);
    }
  }
}

const sock = new DerivSocket();

export class DerivProvider {
  async getBars(ticker, timeframe, range = {}) {
    const gran = toGranularity(timeframe);
    const fromSec = range.from ? Math.floor(range.from / 1000) : null;
    const want = Math.min(range.limit || MAX_BARS, MAX_BARS);
    let end = range.to ? Math.floor(range.to / 1000) : 'latest';
    const all = new Map();

    // Request older and older pages until we have enough or run out of history
    for (let guard = 0; guard < 20; guard++) {
      const endSec = typeof end === 'number' ? end : Math.floor(Date.now() / 1000);
      const need = fromSec
        ? Math.ceil((endSec - fromSec) / gran) + 2
        : want - all.size;
      const count = Math.max(1, Math.min(PAGE, need, MAX_BARS - all.size));

      const d = await sock.request({
        ticks_history: ticker,
        style: 'candles',
        granularity: gran,
        adjust_start_time: 1,
        end,
        count
      });

      const candles = d.candles || [];
      if (!candles.length) break;

      let added = 0;
      for (const c of candles) {
        const t = c.epoch * 1000;
        if (!all.has(t)) {
          all.set(t, { time: t, open: +c.open, high: +c.high, low: +c.low, close: +c.close });
          added++;
        }
      }

      const earliest = candles[0].epoch;
      if (!added) break;
      if (fromSec && earliest <= fromSec) break;
      if (!fromSec && all.size >= want) break;
      if (candles.length < count) break; // reached the start of history
      end = earliest - 1;
    }

    let bars = [...all.values()].sort((a, b) => a.time - b.time);
    if (fromSec) bars = bars.filter((b) => b.time >= fromSec * 1000);
    return bars;
  }

  async listSymbols() {
    let list = [];
    try {
      const d = await sock.request({ active_symbols: 'brief' });
      list = (d.active_symbols || [])
        .map((x) => {
          const sym = x.underlying_symbol || x.symbol;
          const g = sym && groupOf(sym, x.market);
          return g && { ticker: sym, description: x.underlying_symbol_name || x.display_name || sym, type: g };
        })
        .filter(Boolean);
    } catch (_) {}
    if (!list.length) {
      list = FALLBACK.map((k) => ({ ticker: k, description: k, type: groupOf(k, '') }));
    }
    return list;
  }

  subscribe(ticker, timeframe, onBar) {
    return sock.subscribe(ticker, toGranularity(timeframe), onBar);
  }
}
