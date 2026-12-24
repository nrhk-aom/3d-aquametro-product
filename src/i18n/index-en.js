// index.html の英語（キーは日本語の文字。src/i18n.js の localizePage を参照）
// 用語は Aquametro の英語の資料（CONTOIL VZ. DN 15–50 データシート VD 4-300 e など）に合わせる
export default {
  'CONTOIL 流量計 3D': 'CONTOIL Flow Meter 3D',
  'Aquametro の油用流量計 CONTOIL（回転ピストン式）を3Dで分解・断面表示し、中を流れる油とピストンの動きから流量を測るしくみを見られます。':
    'Explore the Aquametro CONTOIL rotary piston oil meter in 3D: take it apart, cut it in half, and see how the oil flowing through and the moving piston measure the flow.',
  '回転ピストン式 油用流量計（VZO 15 の目安）': 'Rotary piston oil meter (modelled on VZO 15)',
  流量: 'Flow rate',
  'ピストンの回転（実際）': 'Piston speed (real)',
  画面の速さ: 'Animation speed',
  '1 回転で送る量': 'Volume per revolution',
  '積算（画面の動き）': 'Total (animated)',
  入口から油が入ってふくらむ区画: 'Chamber filling from the inlet',
  出口へ押し出される区画: 'Chamber emptying to the outlet',
  閉じる: 'Close',
  分解の手順を終わる: 'End the disassembly steps',
  '← 前へ': '← Back',
  '次へ →': 'Next →',
  'この部品の形と位置は、資料に説明がないため推定で描いています。':
    'The shape and position of this part are estimated, because the published documents do not describe it.',
  この部品だけ見る: 'Show this part only',
  半透明にする: 'Make transparent',
  隠す: 'Hide',
  メニューを開閉: 'Open or close the menu',
  '≡ メニュー': '≡ Menu',
  機種: 'Model',
  全機種の表示部を並べて比べる: 'Compare the registers of all models side by side',
  '計量部（本体・計量室・ピストン）は全機種で共通で、上に載る表示部が違います。':
    'The measuring part (housing, measuring chamber, rotary piston) is the same on every model; only the register (display unit) on top differs.',
  見る: 'View',
  全体を見る: 'Overview',
  計量室を上から: 'Measuring chamber from above',
  半分に切る: 'Cut in half',
  分解する: 'Explode',
  流れを透かして見る: 'See-through flow',
  はじめに戻す: 'Reset',
  'ドラッグで回転、右ドラッグ（2本指）で移動、ホイール（ピンチ）でズーム。部品をクリックすると説明が出ます。':
    'Drag to rotate, right-drag (two fingers) to pan, scroll (pinch) to zoom. Click a part to see its description.',
  分解: 'Exploded',
  組み立て: 'Assembled',
  組み立てる: 'Assemble',
  '1 つずつ分解する': 'Step-by-step disassembly',
  '「次へ」「前へ」で部品を 1 つずつ外し、外す部品とその役目を説明します。':
    'Remove the parts one at a time with Next and Back, with an explanation of each part and what it does.',
  断面: 'Section',
  前後に: 'Front/back',
  左右に: 'Left/right',
  水平に: 'Horizontal',
  切る位置: 'Cut position',
  '切り口は明るい色で塗っています。流れに乗る粒は切らずに残します。':
    'Cut faces are painted in a light colour. Flow particles are not cut.',
  動き: 'Motion',
  '実際の 1/100': '1/100 of real speed',
  '実際の 1/50': '1/50 of real speed',
  '実際の 1/20': '1/20 of real speed',
  '実際の 1/10': '1/10 of real speed',
  '実際の 1/4': '1/4 of real speed',
  実際の速さ: 'Real speed',
  一時停止: 'Pause',
  少し進める: 'Step',
  '積算を 0 に': 'Reset total',
  流れの表示: 'Flow display',
  流路の油: 'Oil in the flow channels',
  計量室の区画の色分け: 'Colour the chamber pockets',
  流れに乗る粒: 'Flow particles',
  油の粒になって中を通る: 'Ride through as a drop of oil',
  '油の一滴の目線で、入口から計量室を通って出口まで流れます（約 30 秒）。':
    'Flow from the inlet through the measuring chamber to the outlet, seen from a drop of oil (about 30 seconds).',
  油の粒の旅を終わる: 'End the ride',
  はじめから: 'Start over',
  部品の名前: 'Part names',
  部品: 'Parts',
  '表示・半透明・隠すを部品ごとに切り替えられます。名前を押すと、その部品が見えるように外側を透かして説明を出します。':
    'Switch each part between Show, Transparent and Hide. Click a name to make the outer parts transparent so that part is visible, and see its description.',
  すべて表示: 'Show all',
  すべて半透明: 'All transparent',
  流量を測るしくみ: 'How it measures flow',
  '入口から入った油は、ストレーナーを通り、本体の下の流路から入口ポートへ上がって計量室に入ります。':
    'Oil entering at the inlet passes the <b>inlet safety filter</b>, runs through the channel in the bottom of the housing and rises through the <b>inlet port</b> into the measuring chamber.',
  '計量室は仕切り板で入口側と出口側に分かれ、その中で切り欠きのあるリングピストンが仕切り板をまたいでいます。':
    'The measuring chamber is divided into an inlet side and an outlet side by the <b>separating plate</b>. A slotted <b>ring-shaped rotary piston</b> straddles the plate.',
  '入口側の区画（青）に入る油の圧力でピストンが押され、ピストンの中心が小さな円を描いて回ります。反対側の区画（橙）の油は、ピストンに押されて出口ポートから出ていきます。':
    'The pressure of the oil filling the inlet-side pocket (blue) pushes the piston, so its centre travels round a small circle. The oil in the opposite pocket (orange) is pushed out through the <b>outlet port</b>.',
  'ピストンの外側と内側の 2 つの区画が交互に満たされ、空になるので、ピストンが 1 周するごとに決まった量（VZO 15 で 12 cm³）が流れます。':
    'The two pockets outside and inside the piston fill and empty in turn, so <b>a fixed volume passes with every revolution of the piston</b> (12 cm³ for VZO 15).',
  'ピストン中心のピンがドライバーを回し、軸の上の駆動マグネットが、上ぶたごしに積算計の従動マグネットを回します。回った数を歯車で数えたものが積算量、回る速さが流量です。':
    'The pin at the centre of the piston turns the <b>driver</b>. The <b>drive magnet</b> on its shaft turns the <b>follower magnet</b> of the register through the top cover (magnetic coupling). The number of turns counted by the gears is the total volume; the speed of rotation is the flow rate.',
  '油を押しのけて体積そのものを数えるので、粘度や温度が変わっても精度が落ちにくく、前後に直管も要りません。':
    'Because it counts the displaced volume itself (positive displacement), accuracy is hardly affected by viscosity or temperature, and no straight pipe runs are needed before or after the meter.',
  ほかの測り方と比べる: 'Compare with other measuring principles',
  '羽根車式（DOMINO AMD / PMD）とコリオリ式（AOM-CM）を、同じ配管に並べて比べられます。':
    'Compare it with an impeller meter (DOMINO AMD / PMD) and a Coriolis meter (AOM-CM) in the same pipeline.',
  '測定方式くらべ 3D を開く →': 'Open Measuring Principles 3D →',
  '参考: Aquametro Oil & Marine「CONTOIL」製品ページ、 CONTOIL VZ. DN15–50 データシート（部品構成・材質・流量範囲・計量室の体積・外形寸法）、 VZF II / VZFA II 取扱説明書、パンフレット。':
    'Sources: <a href="https://www.aquametro-oil-marine.com/en/products/contoil.html" target="_blank" rel="noopener">Aquametro Oil &amp; Marine CONTOIL product page</a>, CONTOIL VZ. DN 15–50 data sheet (components, materials, flow ranges, measuring chamber volume, dimensions), VZF II / VZFA II operating instructions, brochure.',
  '外形は VZO 15（ねじ込み形）のカタログの写真と寸法表（長さ 165 mm、幅 105 mm、高さ 106 mm）に合わせ、内部の寸法・形は原理が分かりやすいように描いたものです。「推定」の付いた部品は資料に説明がなく、形や位置を推定しています。メーカーの図面・公式の3Dデータではありません。':
    'The exterior follows the catalogue photos and dimension table of the VZO 15 (threaded ends: length 165 mm, width 105 mm, height 106 mm). Internal dimensions and shapes are drawn to make the principle easy to follow. Parts marked "est." are not described in the documents, so their shape and position are estimated. This is not a manufacturer drawing or official 3D data.',
};
