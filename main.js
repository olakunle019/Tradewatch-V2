import { Vela } from '@luxalgo/vela';

// Fake sample candles, just to prove Vela works
const bars = [];
let price = 1000;
const start = Date.now() - 300 * 3600 * 1000;
for (let i = 0; i < 300; i++) {
  const open = price;
  const close = open + (Math.random() - 0.5) * 20;
  const high = Math.max(open, close) + Math.random() * 8;
  const low = Math.min(open, close) - Math.random() * 8;
  bars.push({ time: start + i * 3600 * 1000, open, high, low, close, volume: 100 });
  price = close;
}

new Vela('#chart', { data: bars, timeframe: '1h', theme: 'dark' });