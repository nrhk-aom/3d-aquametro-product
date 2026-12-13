import { L } from '../i18n.js';
// 比べるときに流す液体。HFO・MGO の粘度と密度は AOM-CM のデータシート（7800e）が
// 定格流量の条件に使っている値。
export const LIQUIDS = [
  { id: 'mgo', name: L('軽油（MGO）', 'Marine gas oil (MGO)'), nu: 5, rho: 830, color: 0xf2c94c },
  { id: 'hfo', name: L('重油（HFO）', 'Heavy fuel oil (HFO)'), nu: 14, rho: 998, color: 0x6b4a1f },
  { id: 'water', name: L('水', 'Water'), nu: 1, rho: 998, color: 0x5fb6ff },
];

export const TAU = Math.PI * 2;
