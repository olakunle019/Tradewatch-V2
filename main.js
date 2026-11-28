import { Vela } from '@luxalgo/vela';
import { DerivProvider } from './deriv.js';

const chart = new Vela('#chart', {
  symbol: 'DERIV:R_100',
  timeframe: '1h',
  theme: 'dark',
  live: true
});

chart.data.registerProvider('deriv', new DerivProvider());
await chart.ready();