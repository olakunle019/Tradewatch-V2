import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { DerivProvider } from './deriv.js';

// Hidden debug box: add ?debug to the page address to show it
const box = document.createElement('pre');
box.style.cssText = 'position:fixed;bottom:0;left:0;right:0;max-height:30%;overflow:auto;margin:0;padding:6px;font:11px monospace;color:#9fe;background:rgba(0,0,0,.75);z-index:99;white-space:pre-wrap;';
if (location.search.includes('debug')) document.body.appendChild(box);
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
  new VelaWorkspace('#chart', {
    layout: false,
    symbol: 'DERIV:R_100',
    timeframe: '60',
    bars: 20000,
    live: true,
    theme: 'dark',
    providers: { deriv: () => deriv },
    persist: true
  });
  log('workspace started');
} catch (e) {
  log('FATAL: ' + e.message);
}