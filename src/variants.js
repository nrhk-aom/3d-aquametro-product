import { L } from './i18n.js';
// CONTOIL DN 15–50 の機種。計量部（本体・計量室・ピストン）は共通で、上に載る表示部が違う。
// 出典: CONTOIL VZ. DN15–50 データシート（VD 4-300 e）、VZF II / VZFA II 取扱説明書（VD 4-365 e）、
//       パンフレット（VD 4-312 e）、製品ページ（VZF3）。
import { createFollowerMagnet } from './parts/followerMagnet.js';
import { createGears } from './parts/gears.js';
import { createCounter } from './parts/counter.js';
import { createRegisterCase } from './parts/registerCase.js';
import { createPulser } from './parts/pulser.js';
import { createSensorBoard, createDisplay, createTempSensor } from './parts/electronic.js';

const mech = (model, extra = []) => () => [
  createFollowerMagnet(),
  createGears(),
  ...extra.map((f) => f()),
  createCounter(),
  createRegisterCase({
    model,
    glands: extra.length ? [{ angle: (200 * Math.PI) / 180 }] : [],
  }),
];

const electronic = (model, { modules = false, glands = 2, extra = '' } = {}) => () => [
  createFollowerMagnet(),
  createTempSensor(),
  createSensorBoard({ modules }),
  createDisplay({ model, extra }),
  createRegisterCase({
    name: L('電子表示のケース（窓・ガラス）', 'Electronic display case (window, glass)'),
    role: L(`${model} の表示部のケース。液晶の窓と操作ボタンがあり、横のケーブルグランドから出力・電源の配線を出します。形は機械式と同じ直径 105 mm の丸形として描いています（高さは推定）。`, `Case of the ${model} display unit, with an LCD window and buttons; output and power cables leave through the cable glands at the side. Drawn as the same round 105 mm diameter shape as the mechanical version (height estimated).`),
    window: 'lcd',
    model: `${model}  15`,
    glands: Array.from({ length: glands }, (_, i) => ({ angle: ((200 + i * 32) * Math.PI) / 180, color: i === 1 ? 'red' : '' })),
    estimate: true,
  }),
];

export const VARIANTS = [
  {
    id: 'VZO',
    name: 'VZO',
    kind: L('機械式（数字ドラム）', 'Mechanical display (number drums)'),
    accuracy: L('±1 %（再現性 ±0.1 %）', '±1 % (repeatability ±0.1 %)'),
    outputs: L('なし（表示だけ）', 'None (display only)'),
    power: L('不要', 'Not required'),
    note: L('最も基本の機種。マグネットカップリングで回る歯車が数字ドラムと針を回します。', 'The basic model. Gears driven by the magnetic coupling turn the number drums and pointer.'),
    estimate: '',
    build: mech('VZO 15'),
  },
  {
    id: 'VZOA',
    name: 'VZOA',
    kind: L('機械式（数字ドラム）・精度クラス A', 'Mechanical display (number drums), accuracy class A'),
    accuracy: L('±0.5 %（CE 付きの VZOA CE は MID 認証、精度等級 0.5）', '±0.5 % (VZOA CE: MID approved, accuracy class 0.5)'),
    outputs: L('なし（表示だけ）', 'None (display only)'),
    power: L('不要', 'Not required'),
    note: L('形と作りは VZO と同じで、検定のしかたが違い精度が高い機種。差を取る測定（行きと戻りの差）にも使います。', 'Same shape and construction as VZO, but calibrated differently for higher accuracy. Also used for differential measurement (supply minus return).'),
    estimate: L('見た目は VZO と同じとして、型式の文字だけを変えています。', 'Drawn the same as VZO; only the type label differs.'),
    build: mech('VZOA 15'),
  },
  {
    id: 'VZO_RV',
    name: 'VZO RV',
    kind: L('機械式 ＋ リードスイッチのパルス', 'Mechanical display + reed pulser'),
    accuracy: '±1 %',
    outputs: L('リードスイッチのパルス（VZO 15 は 0.1 L または 1 L/パルス）', 'Reed switch pulses (VZO 15: 0.1 L or 1 L per pulse)'),
    power: L('不要', 'Not required'),
    note: L('数字ドラムに加えて、遠くの積算計やデータ収集へパルスを送ります。', 'In addition to the number drums, sends pulses to a remote totaliser or data logger.'),
    estimate: L('パルス発信器の円板と接点の位置は推定です。', 'The positions of the pulser disc and contact are estimated.'),
    build: mech('VZO 15 RV', [() => createPulser('RV')]),
  },
  {
    id: 'VZO_IN',
    name: 'VZO IN',
    kind: L('機械式 ＋ 誘導形のパルス（NAMUR）', 'Mechanical display + inductive pulser (NAMUR)'),
    accuracy: '±1 %',
    outputs: L('誘導形パルス（VZO 15 は 0.01 L/パルス）', 'Inductive pulses (VZO 15: 0.01 L per pulse)'),
    power: L('5〜25 V DC（センサー用）', '5–25 V DC (for the sensor)'),
    note: L('細かいパルスが出るので、バーナーの制御などに使います。', 'The fine pulse resolution suits applications such as burner control.'),
    estimate: L('パルス発信器の円板とセンサーの位置は推定です。', 'The positions of the pulser disc and sensor are estimated.'),
    build: mech('VZO 15 IN', [() => createPulser('IN')]),
  },
  {
    id: 'VZF2',
    name: 'VZF II',
    kind: L('電子表示（液晶）', 'Electronic display unit (LCD)'),
    accuracy: '±1 %',
    outputs: L('デジタル出力 2 つ（体積パルス・流量・上下限・状態から選ぶ）、4〜20 mA（受動）', '2 digital outputs (volume pulses, flow, limit switch or state, selectable), 4–20 mA (passive)'),
    power: L('4〜20 mA の 2 線式ループから受ける（6〜30 V DC）', 'External power supply via the 4–20 mA 2-wire current loop (6–30 V DC)'),
    note: L('温度センサー（Pt1000）付きで、基準温度での体積や、設定した密度から質量も出せます。', 'With a temperature sensor (Pt1000); can also give volume at reference temperature and mass from a set density.'),
    estimate: L('中の基板・センサー・表示の配置と、ケースの高さは推定です（資料に内部の説明がないため）。', 'The layout of the internal board, sensor and display, and the case height, are estimated (the documents do not describe the inside).'),
    build: electronic('VZF II'),
  },
  {
    id: 'VZFA2',
    name: 'VZFA II',
    kind: L('電子表示（液晶）・精度クラス A', 'Electronic display unit (LCD), accuracy class A'),
    accuracy: L('±0.5 %（特別な直線化校正で ±0.3 %、CE 付きは MID 認証）', '±0.5 % (±0.3 % with special linearised calibration; CE version MID approved)'),
    outputs: L('VZF II と同じ', 'Same as VZF II'),
    power: L('VZF II と同じ', 'Same as VZF II'),
    note: L('VZF II の精度の高い機種。2 台を組にした差の測定（エンジンの燃料消費など）にも使います。', 'The higher-accuracy version of VZF II. Also used in pairs for differential measurement (such as engine fuel consumption).'),
    estimate: L('VZF II と同じ見た目として描いています。中の配置とケースの高さは推定です。', 'Drawn the same as VZF II. The internal layout and case height are estimated.'),
    build: electronic('VZFA II'),
  },
  {
    id: 'VZF3',
    name: 'VZF3',
    kind: L('電子表示（液晶）・新しい世代', 'Electronic display unit (LCD), new generation'),
    accuracy: L('0.1〜1 %（製品ページの範囲）', '0.1–1 % (range on the product page)'),
    outputs: L('Modbus RTU（RS-485）、Qmin/Qmax の上下限スイッチ、差し替えできるモジュール', 'Modbus RTU over RS-485, limiting value switch Qmin/Qmax, optional plug-in modules'),
    power: L('資料を読めず不明', 'Unknown (documents not available)'),
    note: L('温度センサー内蔵で、質量流量の測定、流量の表示（バーナーの調整用）、リセットできる積算に対応します。', 'Integrated temperature sensor; supports mass flow measurement, flow rate display (for burner adjustment) and a resettable counter.'),
    estimate:
      L('取扱説明書を読めなかったので、製品ページの説明だけをもとにした推定の形です。表示部の形・大きさ、モジュールの位置は実物と違う可能性が高いです。', 'The operating instructions could not be read, so this shape is estimated from the product page description only. The shape and size of the display unit and the module positions probably differ from the real product.'),
    build: electronic('VZF3', {
      modules: true,
      glands: 2,
      extra: L('VZF3 では温度も表示し、Modbus（RS-485）で上位のシステムにつなげます。', 'VZF3 also shows the temperature and connects to a higher-level system via Modbus (RS-485). '),
    }),
  },
  {
    id: 'DFM',
    name: 'DFM',
    kind: L('表示なし（パルスだけのブラインドユニット）', 'No display (DFM blind unit, pulses only)'),
    accuracy: '±1 %',
    outputs: L('オープンドレインのパルス', 'Open-drain pulses'),
    power: L('6〜32 V DC', '6–32 V DC'),
    note: L('表示を持たず、パルスだけを遠方の表示器や制御盤へ送る機種。実物は DN 20 と DN 25 だけで、ここでは比べやすいように DN 15 の本体に載せています。', 'Has no display and only sends pulses to a remote display or control panel. It exists only in DN 20 and DN 25; here it is mounted on the DN 15 housing for easy comparison.'),
    estimate: L('ふたの形と中の基板の配置は推定です。', 'The cover shape and internal board layout are estimated.'),
    build: () => [
      createFollowerMagnet(),
      createSensorBoard(),
      createRegisterCase({
        name: L('ブラインドユニットのケース', 'Blind unit case'),
        role: L('表示のないケース。中の基板が回転を読み取り、ケーブルグランドからパルスを送ります。形は推定です。', 'A case without a display. The board inside reads the rotation and sends pulses through the cable gland. The shape is estimated.'),
        window: 'none',
        model: 'DFM',
        glands: [{ angle: (200 * Math.PI) / 180 }],
        estimate: true,
      }),
    ],
  },
];
