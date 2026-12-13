import { L } from '../i18n.js';
// 部品の一覧。並びは「組み立てる順」（下から上）で、画面の部品リストもこの順に出す
import { createHousing } from './housing.js';
import { createCouplings } from './couplings.js';
import { createStrainer } from './strainer.js';
import { createSmallGasket, createBigGasket } from './gaskets.js';
import { createChamber } from './chamber.js';
import { createPlate } from './plate.js';
import { createPiston } from './piston.js';
import { createRoller } from './roller.js';
import { createDriver } from './driver.js';
import { createCover } from './cover.js';
import { createCoverScrews, createLidScrews } from './screws.js';
import { createDriveMagnet } from './driveMagnet.js';
import { createTopLid } from './topLid.js';

// どの機種でも同じ計量部（本体・計量室・ピストン）
export function createSharedParts() {
  return [
    createHousing(),
    createCouplings(),
    createStrainer(),
    createSmallGasket(),
    createChamber(),
    createPlate(),
    createPiston(),
    createRoller(),
    createDriver(),
    createCover(),
    createCoverScrews(),
    createDriveMagnet(),
    createBigGasket(),
    createTopLid(),
    createLidScrews(),
  ];
}

// 部品のまとまり（画面の部品リストの見出し）。表示部は機種ごとに variants.js で決まる
export const SHARED_GROUPS = [
  { name: L('本体', 'Housing'), ids: ['housing', 'couplings', 'strainer', 'smallGasket', 'bigGasket', 'topLid', 'lidScrews'] },
  { name: L('計量部（流れを測る部分・全機種共通）', 'Measuring part (common to all models)'), ids: ['chamber', 'plate', 'piston', 'roller', 'driver', 'cover', 'coverScrews', 'driveMagnet'] },
];
