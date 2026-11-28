import { Vela } from '@luxalgo/vela';
import { DerivProvider } from './deriv.js';

// On-screen log so we can see what's happening
const box = document.createElement('pre');
box.style.cssText = 'position:fixed;top:0;left:0;right:0;max-height:40%;overflow:auto;margin:0;padding:6px;font:11px monospace;color:#9fe;background:rgba(0,0,0,.75);z-index:99;white-space:pre-wrap;';
document.body.appendChild(box);
const log = (m) => { box.textContent += m + '\n'; };
window.addEventListener('error', (e) => log('ERROR: ' + e.message));
window.addEventListener('unhandledrejection', (e) => log('REJECTED: ' + ((e.reason && e.reason.message) || e.reason)));

const deriv = new DerivProvider();
const realGetBars = deriv.getBars.bind(deriv);
deriv.getBars = async (ticker, tf, range) => {
  const t0 = Date.now();
  log('getBars ' + ticker + ' ' + tf);
  try {
    const bars = await realGetBars(ticker, tf, range);
    log('got ' + bars.length + ' bars in ' + (Date.now() - t0) + 'ms');
    return bars;
  } catch (e) {
    log('getBars FAILED: ' + e.message);
    throw e;
  }
};

try {
  log('starting');
  const chart = new Vela('#chart', {
    symbol: 'DERIV:R_100',
    timeframe: '1h',
    bars: 20000,

    theme: 'dark',
    live: true
  });
  chart.data.registerProvider('deriv', deriv);
  log('provider registered');
  await chart.ready();
  log('chart ready');
  chart.historyComplete().then(() => log('history complete'));
} catch (e) {
  log('FATAL: ' + e.message);
}