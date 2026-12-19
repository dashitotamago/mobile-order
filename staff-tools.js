/* 会計画面(cashier.html)で使う、スタッフ用の3つの機能(Firebase版)
 *   ・注文・席料の入力(口頭で聞いた注文や席料を入れる)
 *   ・売切の設定(お客様の注文画面にすぐ反映)
 *   ・卓の案内(空席 → 利用中 / 利用中 → 空席)
 * 使い方:ページで <script src="staff-tools.js"></script> を読み込み、スタッフのログイン後に
 *   StaffTools.init({ fbp:import('./fb.js'), snack:(text)=>{}, onAdded:(r)=>{} }) を呼ぶ。
 *   ボタンからは StaffTools.openEntry(卓ID, 'menu'|'seat') / openSold() / openGuide() を呼ぶ。 */
(() => {
  const CFG = Object.assign({ SEAT_FEE:'', TAX_RATE:0.10 }, window.MO_CONFIG || {});
  const TXS = Number(CFG.TAX_RATE) ? '税抜' : '税込';   /* 金額の表記 */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const yen = n => Number(n || 0).toLocaleString('ja-JP') + '円';
  const mem = {};
  const store = {
    get(k, d){ try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return k in mem ? mem[k] : d; } },
    set(k, v){ mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const SEAT_KEY = 'mo_seat_price';

  /* ---------- 見た目(このファイルだけで完結させる) ---------- */
  const css = `
.st-sheet{position:fixed;inset:0;z-index:38;background:var(--bg,#1d1c1a);color:var(--text,#f6f2e9);display:flex;flex-direction:column;font-family:inherit}
.st-sheet[hidden]{display:none}
.st-sheet>header{display:flex;align-items:center;gap:12px;padding:calc(10px + env(safe-area-inset-top)) 10px 10px 18px;background:var(--bar,#262422);box-shadow:0 1px 0 #0008}
.st-sheet>header h2{font-size:18px;font-weight:900;margin:0}
.st-sheet .st-x{margin-left:auto;width:46px;height:46px;display:grid;place-items:center;font-size:22px;color:var(--mute,#a59f93);background:none;border:0}
.st-body{flex:1;overflow-y:auto;padding:14px 18px 20px}
.st-sheet h3{font-size:14px;font-weight:700;color:var(--mute,#a59f93);margin:16px 0 8px}
.st-sheet h3:first-child{margin-top:0}
.st-sheet button{font:inherit;color:inherit;cursor:pointer;border:0}
.st-lead{font-size:13.5px;color:var(--mute,#a59f93);line-height:1.6;margin:0}
.st-chips{display:flex;flex-wrap:wrap;gap:8px}
.st-chip{min-height:44px;padding:0 16px;border-radius:999px;background:var(--chip,#45413c);color:#d9d3c7;font-weight:700;font-size:15px}
.st-chip small{margin-left:6px;font-size:12px;font-weight:500;opacity:.8}
.st-chip[aria-pressed=true]{background:var(--accent,#f6b400);color:var(--accent-ink,#221b00)}
.st-tabs{display:flex;background:var(--chip,#45413c);border-radius:10px;padding:3px;margin-top:18px;width:max-content}
.st-tabs button{min-height:40px;padding:0 18px;border-radius:8px;font-weight:700;font-size:15px;color:#d9d3c7;background:none}
.st-tabs button[aria-pressed=true]{background:var(--accent,#f6b400);color:var(--accent-ink,#221b00)}
.st-menu{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.st-mi{position:relative;display:grid;gap:2px;min-height:64px;padding:10px 12px;border-radius:10px;background:var(--panel,#322f2c);text-align:left}
.st-mi b{font-size:15px;line-height:1.3}
.st-mi span{font-size:13px;color:var(--mute,#a59f93)}
.st-mi i{position:absolute;top:-6px;right:-6px;min-width:26px;height:26px;padding:0 7px;border-radius:13px;display:grid;place-items:center;background:var(--accent,#f6b400);color:var(--accent-ink,#221b00);font-style:normal;font-weight:900;font-size:14px}
.st-mi.sold{opacity:.55}
.st-mi em{font-style:normal;font-size:13px;font-weight:700;color:#7fd39a}
.st-mi.soldout{background:#3b2622;outline:2px solid var(--alert,#ff7a5c)}
.st-mi.soldout em{color:var(--alert,#ff7a5c)}
.st-mi.busy{opacity:.5}
.st-pick{margin-bottom:12px;padding:14px;border-radius:12px;background:var(--panel,#322f2c);border:2px solid var(--accent,#f6b400);display:grid;gap:10px}
.st-pick[hidden]{display:none}
.st-pkt{font-size:16px;font-weight:900;margin:0}
.st-pkg{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.st-pkg>span{min-width:5em;font-size:13px;font-weight:700;color:var(--mute,#a59f93)}
.st-pkb{display:flex;gap:10px}
.st-add{min-height:48px;padding:0 22px;border-radius:12px;background:var(--accent,#f6b400);color:var(--accent-ink,#221b00);font-weight:900;font-size:16px}
.st-add:disabled{background:var(--chip,#45413c);color:var(--mute,#a59f93)}
.st-btn{min-height:46px;padding:0 16px;border-radius:10px;background:var(--chip,#45413c);font-weight:700;font-size:15px}
.st-seat{display:grid;gap:14px;margin-top:16px;max-width:460px}
.st-seat[hidden]{display:none}
.st-seat label{display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:700;font-size:15px}
.st-seat input[inputmode]{width:120px;min-height:46px;padding:0 12px;border-radius:10px;border:1px solid var(--line,#57524b);background:var(--field,#211f1d);color:var(--text,#f6f2e9);font:inherit;font-size:18px;text-align:right}
.st-stepper{display:flex;align-items:center;gap:10px}
.st-stepper button{width:44px;height:44px;border-radius:50%;background:var(--chip,#45413c);font-size:22px;font-weight:700}
.st-stepper output{min-width:2ch;text-align:center;font-size:18px;font-weight:900}
.st-picked{margin-top:16px;display:grid;gap:2px}
.st-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line,#57524b)}
.st-row .nm{flex:1;min-width:0;font-weight:700}
.st-row .nm small{display:block;font-weight:500;font-size:12.5px;color:var(--mute,#a59f93)}
.st-row .amt{min-width:5em;text-align:right;font-weight:700}
.st-err{margin-top:12px;padding:10px 12px;border-radius:8px;background:#4f2a21;color:#ffd9cf;font-size:14px;font-weight:700}
.st-err[hidden]{display:none}
.st-sheet>footer{display:flex;align-items:center;gap:14px;padding:12px 18px calc(12px + env(safe-area-inset-bottom));background:var(--bar,#262422);box-shadow:0 -1px 0 #0008}
.st-sheet>footer p{flex:1;font-size:14px;color:var(--mute,#a59f93);margin:0}
.st-sheet>footer p b{font-size:20px;color:var(--text,#f6f2e9);margin-left:6px}
.st-sheet>footer .st-add{min-height:54px;padding:0 26px;font-size:17px}
.st-tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:14px}
.st-tcell{display:grid;gap:4px;padding:16px 12px;border-radius:12px;background:var(--panel,#322f2c);border:2px solid transparent;text-align:center}
.st-tcell b{font-size:24px;font-weight:900}
.st-tcell span{font-size:14px;font-weight:700;color:var(--mute,#a59f93)}
.st-tcell em{font-style:normal;font-size:12px;color:var(--mute,#a59f93)}
.st-tcell.open{border-color:#58c27d;background:#24352a}
.st-tcell.open span{color:#7fd39a}
.st-tcell.armed{border-color:var(--alert,#ff7a5c);background:#3b2622}
.st-tcell.armed em{color:var(--alert,#ff7a5c);font-weight:700}
.st-tcell.mvsrc{border-color:var(--accent,#f6b400);background:#3a3115}
.st-tcell.mvdim{opacity:.35}
.st-mvbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:12px;background:#3a3115;border:2px solid var(--accent,#f6b400);font-weight:700}
.st-mvbar[hidden]{display:none}
.st-mvbar p{margin:0 auto 0 0}
.st-nomi{margin-top:4px;padding:12px 14px;border-radius:12px;background:#203a2b;border:2px solid #58c27d;display:grid;gap:8px}
.st-nomi[hidden]{display:none}
.st-nomi p{margin:0;font-weight:700}
.st-nomi p b{font-size:20px}
.st-nomi.over{background:#3b2622;border-color:var(--alert,#ff7a5c)}
.st-nomi .st-pkb{flex-wrap:wrap}
.st-tcell small{font-size:12px;color:#bfe8cc;font-weight:700}
.st-gnew{position:fixed;inset:0;z-index:1100;background:#000b;display:flex;align-items:flex-end;justify-content:center}
.st-gnew[hidden]{display:none}
.st-gnew .in{width:min(720px,100%);max-height:92dvh;overflow-y:auto;background:var(--bg,#1d1c1a);border-radius:18px 18px 0 0;padding:18px 18px calc(18px + env(safe-area-inset-bottom));display:grid;gap:14px}
.st-gnew h2{margin:0;font-size:20px;font-weight:900}
.st-gnew h3{margin:0 0 6px}
.st-gnew .need{color:var(--alert,#ff7a5c);font-size:12px;font-weight:700;margin-left:6px}
.st-gnew .need[hidden]{display:none}
.st-gnew .st-chip[aria-pressed="true"]{background:var(--accent,#f6b400);color:var(--accent-ink,#221b00)}
.st-gnew .gsum{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-top:6px;border-top:1px solid #ffffff14}
.st-gnew .gsum p{margin:0 auto 0 0;font-size:14px;color:var(--sub,#d2ccc0)}
.st-gnew .gsum b{font-size:20px;color:var(--text,#f6f2e9)}
.st-summary{display:flex;gap:14px;font-size:14px;color:var(--mute,#a59f93);margin-top:10px}
.st-summary b{color:var(--text,#f6f2e9);font-size:17px;margin-left:4px}`;

  const html = `
<div class="st-sheet" id="stEntry" hidden role="dialog" aria-modal="true" aria-labelledby="stEntryT">
  <header><h2 id="stEntryT">注文・席料を入力</h2><button class="st-x" data-st-close aria-label="閉じる">✕</button></header>
  <div class="st-body">
    <h3>卓</h3>
    <div class="st-chips" id="stTables"></div>
    <div class="st-tabs" id="stTabs" role="group" aria-label="入力するもの"><button data-tab="menu" aria-pressed="true">料理・ドリンク</button><button data-tab="seat" aria-pressed="false">席料・コース・飲み放題</button></div>
    <div id="stMenuWrap">
      <h3>カテゴリ</h3>
      <div class="st-chips" id="stCats"></div>
      <h3>商品(押した回数だけ追加されます)</h3>
      <div class="st-pick" id="stPick" hidden></div>
      <div class="st-menu" id="stMenu"></div>
    </div>
    <div class="st-seat" id="stSeat" hidden>
      <div class="st-nomi" id="stNomiNow" hidden></div>
      <div><h3>コース</h3><div class="st-chips" id="stCourses"></div></div>
      <div><h3>飲み放題</h3><div class="st-chips" id="stPlans"></div><p class="st-lead" id="stPlanNote" style="margin-top:6px"></p></div>
      <label>人数<span class="st-stepper"><button data-seat="-1" aria-label="減らす">−</button><output id="stSeatN">1</output><button data-seat="1" aria-label="増やす">＋</button></span></label>
      <label>席料 1人あたり(${TXS})<span><input id="stSeatPrice" inputmode="numeric" aria-label="席料の単価"> 円</span></label>
      <p class="st-lead" id="stSeatSum"></p>
      <label style="justify-content:flex-start;font-weight:500;font-size:14px"><input type="checkbox" id="stSeatOn" style="width:20px;height:20px;accent-color:var(--accent,#f6b400)"> 席料をこの注文に含める</label>
    </div>
    <div class="st-picked" id="stPicked"></div>
    <p class="st-err" id="stErr" hidden></p>
  </div>
  <footer><p id="stSum"></p><button class="st-add" id="stSend" disabled>追加する</button></footer>
</div>
<div class="st-sheet" id="stSold" hidden role="dialog" aria-modal="true" aria-labelledby="stSoldT">
  <header><h2 id="stSoldT">売切の設定</h2><button class="st-x" data-st-close aria-label="閉じる">✕</button></header>
  <div class="st-body">
    <p class="st-lead">商品を押すと「販売中」と「売切」が切り替わります。お客様の注文画面にすぐ反映され、売切の商品は注文できなくなります。売切は翌営業日(朝${Math.min(Math.max(Number(CFG.DAY_START_HOUR ?? 4) || 0, 0), 12)}時以降)に自動で販売中に戻ります。</p>
    <div class="st-chips" id="stSCats" style="margin-top:12px"></div>
    <div class="st-menu" id="stSMenu" style="margin-top:14px"></div>
  </div>
</div>
<div class="st-sheet" id="stGuide" hidden role="dialog" aria-modal="true" aria-labelledby="stGuideT">
  <header><h2 id="stGuideT">卓の案内</h2><button class="st-btn" id="stMvBtn" style="margin-left:auto">席を移動</button><button class="st-x" data-st-close aria-label="閉じる">✕</button></header>
  <div class="st-body">
    <p class="st-lead">お客様をお席に案内したら、その卓を押して「利用中」にしてください。利用中の卓だけQRコードから注文できます。会計画面で会計済にすると、自動で空席に戻ります。</p>
    <div class="st-mvbar" id="stMvBar" hidden><p id="stMvTxt"></p><button class="st-btn" id="stMvCancel">やめる</button></div>
    <div class="st-summary" id="stGSum"></div>
    <div class="st-tgrid" id="stGrid"></div>
  </div>
</div>
<div class="st-gnew" id="stGNew" hidden role="dialog" aria-modal="true" aria-labelledby="stGNewT">
  <div class="in">
    <h2 id="stGNewT">案内</h2>
    <div><h3>人数<span class="need" id="stGNeedN">選んでください</span></h3><div class="st-chips" id="stGN"></div></div>
    <div><h3>ご利用<span class="need" id="stGNeedP">選んでください</span></h3><div id="stGPlans" style="display:grid;gap:10px"></div></div>
    <div class="gsum"><p id="stGSumTxt"></p><button class="st-btn" data-gcancel>やめる</button><button class="st-add" id="stGGo" disabled>案内する</button></div>
  </div>
</div>`;

  const $ = s => document.getElementById(s);
  let fbp = null, snack = () => {}, onAdded = () => {}, started = false;
  const tablesCbs = [];
  const E = { courses:[], plans:[], course:null, plan:null, tables:[], menu:[], menuAll:[], settingsPrice:undefined, tableId:null, tab:'menu', cat:null, cart:new Map(), pick:null, seatN:1, seatPrice:'', seatOn:false, sending:false };
  const SD = { cat:null, busy:new Set() };
  const G = { id:null, n:0, plan:'', price:'', busy:false };
  const MV = { on:false, from:null, busy:false };   /* 席移動:利用中の卓 → 空席 */   /* 夜の案内:客数とご利用(アラカルト・コース) */
  let armed = null;

  function mount(){
    if ($('stEntry')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const box = document.createElement('div'); box.innerHTML = html; document.body.append(...box.children);
    bind();
  }
  const anyOpen = () => ['stEntry', 'stSold', 'stGuide'].some(id => !$(id).hidden);
  function show(id){ $(id).hidden = false; document.body.style.overflow = 'hidden'; }
  function hide(id){ $(id).hidden = true; if (id === 'stGuide') armed = null; if (!anyOpen()) document.body.style.overflow = ''; }

  /* ---------- 注文・席料の入力 ---------- */
  const eGroups = m => (m.opts || []).filter(g => g && g.name && (g.choices || []).length);
  const eItems = () => [...E.cart].map(([key, x]) => ({ key, m:E.menu.find(m => m.id === x.id), qty:x.qty, opts:x.opts || [] })).filter(x => x.m);
  const eAdd = (id, opts) => { const key = id + '|' + opts.join('/'), x = E.cart.get(key); E.cart.set(key, { id, opts, qty:Math.min((x ? x.qty : 0) + 1, 99) }); };
  function openEntry(tableId, tab){
    mount();
    E.tableId = tableId || null; E.tab = tab || 'menu'; E.cart = new Map(); E.pick = null; E.seatN = 1; E.seatOn = tab === 'seat'; E.course = null; E.plan = null;
    if (fbp) fbp.then(fb => fb.getSettings()).then(loadFees).catch(() => {});
    E.seatPrice = String(E.settingsPrice ?? store.get(SEAT_KEY, CFG.SEAT_FEE ?? ''));
    $('stSeatPrice').value = E.seatPrice; $('stErr').hidden = true;
    show('stEntry'); renderEntry();
  }
  const tms = v => v && typeof v.toMillis === 'function' ? v.toMillis() : Number(v) || 0;
  /* 卓の飲み放題:今の来店の区切りで始めたものだけ有効 */
  const nomiOf = t => t && t.nomiUntil && t.nomiSession && t.nomiSession === t.session ? { until:tms(t.nomiUntil), name:t.nomiName || '飲み放題' } : null;
  const hm = ms => { const d = new Date(ms); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function loadFees(st){
    E.courses = Array.isArray(st.courses) ? st.courses : []; E.plans = Array.isArray(st.nomiPlans) ? st.nomiPlans : [];
    if (st.seatFee != null) E.settingsPrice = Number(st.seatFee);
    if (Array.isArray(st.dayparts) && st.dayparts.length) E.parts = st.dayparts;
    renderEntry(); renderGuide(); renderGNew();
  }
  const feeSum = () => { const c = E.courses.find(x => x.id === E.course), p = E.plans.find(x => x.id === E.plan);
    return (c ? c.price * E.seatN : 0) + (p ? p.price * E.seatN : 0); };
  function renderEntry(){
    if (!$('stEntry') || $('stEntry').hidden) return;
    $('stTables').innerHTML = E.tables.length ? E.tables.map(t => `<button class="st-chip" data-etable="${esc(t.id)}" aria-pressed="${t.id === E.tableId}">${esc(t.name)}<small>${t.open ? '利用中' : '空席'}</small></button>`).join('')
      : '<p class="st-lead">卓がまだ登録されていません。QRコード作成ページで卓を追加してください。</p>';
    document.querySelectorAll('#stTabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === E.tab));
    $('stMenuWrap').hidden = E.tab !== 'menu'; $('stSeat').hidden = E.tab !== 'seat';
    const cats = [...new Set(E.menu.map(m => m.cat || 'その他'))];
    if (!E.cat || !cats.includes(E.cat)) E.cat = cats[0] || null;
    $('stCats').innerHTML = cats.map(c => `<button class="st-chip" data-ecat="${esc(c)}" aria-pressed="${c === E.cat}">${esc(c)}</button>`).join('');
    const its = eItems();
    $('stMenu').innerHTML = E.menu.filter(m => (m.cat || 'その他') === E.cat).map(m => {
      const n = its.filter(x => x.m.id === m.id).reduce((a, x) => a + x.qty, 0);
      return `<button class="st-mi${m.sold ? ' sold' : ''}" data-eitem="${esc(m.id)}"><b>${esc(m.name)}</b><span>${yen(m.price)}${m.sold ? ' ・ 売り切れ' : ''}${eGroups(m).length ? ' ・ 選択あり' : ''}</span>${n ? `<i>${n}</i>` : ''}</button>`;
    }).join('') || '<p class="st-lead">メニューがありません。</p>';
    $('stSeatN').textContent = E.seatN; $('stSeatOn').checked = E.seatOn;
    const chip = (attr, id, label, on) => `<button class="st-chip" ${attr}="${esc(id)}" aria-pressed="${on}">${label}</button>`;
    $('stCourses').innerHTML = E.courses.length ? chip('data-course', '', 'なし', !E.course) + E.courses.map(c => chip('data-course', c.id, `${esc(c.name)}<small>${yen(c.price)}${c.nomi ? `・飲み放題${c.min || 90}分` : ''}</small>`, E.course === c.id)).join('')
      : '<p class="st-lead">コースはまだありません。メニュー管理の「コース・飲み放題」で登録してください。</p>';
    $('stPlans').innerHTML = E.plans.length ? chip('data-plan', '', 'なし', !E.plan) + E.plans.map(p => chip('data-plan', p.id, `${esc(p.name)}<small>${yen(p.price)} ・ ${p.min}分</small>`, E.plan === p.id)).join('')
      : '<p class="st-lead">飲み放題はまだありません。メニュー管理の「コース・飲み放題」で登録してください。</p>';
    const tt = E.tables.find(x => x.id === E.tableId), nm = nomiOf(tt), left = nm ? Math.ceil((nm.until - Date.now()) / 60000) : 0;
    $('stNomiNow').hidden = !nm; $('stNomiNow').classList.toggle('over', !!nm && left <= 0);
    if (nm) $('stNomiNow').innerHTML = left > 0 ? `<p>${esc(nm.name)} 実施中 ・ 残り <b>${left}分</b>(${hm(nm.until)}まで)</p><div class="st-pkb"><button class="st-btn" data-nomiext="30">30分延長</button><button class="st-btn" data-nomiend>今すぐ終了</button></div>`
      : `<p>${esc(nm.name)} は ${hm(nm.until)} に終了しました(お客様は飲み放題メニューを頼めません)</p><div class="st-pkb"><button class="st-btn" data-nomiext="30">30分延長して再開</button></div>`;
    const sp = E.plans.find(x => x.id === E.plan);
    $('stPlanNote').textContent = sp ? `追加した時刻から${sp.min}分間、お客様の注文画面に飲み放題メニュー(0円)が出ます。${nm && left > 0 ? '今の飲み放題は、追加した時刻から数え直しになります。' : ''}` : '';
    const price = Number(E.seatPrice) || 0;
    $('stSeatSum').textContent = `席料 ${yen(price)} × ${E.seatN}人 = ${yen(price * E.seatN)}(${TXS})`;
    const pm = E.pick && E.menu.find(m => m.id === E.pick.id);
    $('stPick').hidden = !pm;
    if (pm) $('stPick').innerHTML = `<p class="st-pkt">${esc(pm.name)}</p>` + eGroups(pm).map((g, gi) => `<div class="st-pkg"><span>${esc(g.name)}${g.required !== false ? '' : '(任意)'}</span>
        ${g.choices.map((c, ci) => `<button class="st-chip" data-pg="${gi}" data-pc="${ci}" aria-pressed="${(E.pick.sel[gi] || []).includes(ci)}">${esc(c)}</button>`).join('')}</div>`).join('')
      + `<div class="st-pkb"><button class="st-add" data-padd>追加する</button><button class="st-btn" data-pcancel>やめる</button></div>`;
    const cc = E.courses.find(x => x.id === E.course), pp = E.plans.find(x => x.id === E.plan);
    const seatRow = (E.seatOn ? `<div class="st-row"><span class="nm">席料<small>${yen(price)} × ${E.seatN}人</small></span><span class="amt">${yen(price * E.seatN)}</span></div>` : '')
      + (cc ? `<div class="st-row"><span class="nm">${esc(cc.name)}<small>${yen(cc.price)} × ${E.seatN}人</small></span><span class="amt">${yen(cc.price * E.seatN)}</span></div>` : '')
      + (pp ? `<div class="st-row"><span class="nm">${esc(pp.name)}<small>${yen(pp.price)} × ${E.seatN}人 ・ ${pp.min}分</small></span><span class="amt">${yen(pp.price * E.seatN)}</span></div>` : '');
    const anyFee = E.seatOn || !!cc || !!pp;
    $('stPicked').innerHTML = its.length || anyFee ? its.map(x => `<div class="st-row"><span class="nm">${esc(x.m.name)}<small>${yen(x.m.price)}${x.opts.length ? ' / ' + esc(x.opts.join(' / ')) : ''}</small></span>
        <span class="st-stepper"><button data-eq="${esc(x.key)}" data-d="-1" aria-label="減らす">−</button><output>${x.qty}</output><button data-eq="${esc(x.key)}" data-d="1" aria-label="増やす">＋</button></span>
        <span class="amt">${yen(x.m.price * x.qty)}</span></div>`).join('') + seatRow : '';
    const n = its.reduce((a, x) => a + x.qty, 0), sum = its.reduce((a, x) => a + x.m.price * x.qty, 0) + (E.seatOn ? price * E.seatN : 0) + feeSum();
    const t = E.tables.find(x => x.id === E.tableId);
    const extra = [E.seatOn ? '席料' : '', cc ? 'コース' : '', pp ? '飲み放題' : ''].filter(Boolean).join('・');
    $('stSum').innerHTML = t ? `卓 ${esc(t.name)} ・ ${n}品${extra ? '+' + extra : ''}(${TXS})<b>${yen(sum)}</b>` : '卓を選んでください';
    $('stSend').disabled = E.sending || !t || (!n && !anyFee) || (E.seatOn && String(E.seatPrice).trim() === '');
    $('stSend').textContent = E.sending ? '送信中…' : n ? '厨房に送る' : pp ? '追加して飲み放題を始める' : '追加する';
  }
  async function send(){
    if (E.sending) return;
    const fb = await fbp, price = Number(E.seatPrice) || 0;
    E.sending = true; $('stErr').hidden = true; renderEntry();
    try {
      const cc = E.courses.find(x => x.id === E.course), pp = E.plans.find(x => x.id === E.plan);
      const r = await fb.staffOrder({ tableId:E.tableId, items:eItems().map(x => ({ id:x.m.id, qty:x.qty, note:x.opts.join(' / ').slice(0, 60) })), seat:E.seatOn ? { qty:E.seatN, price } : null,
        course:cc ? { ...cc, qty:E.seatN } : null, nomi:pp ? { ...pp, qty:E.seatN } : null, menu:E.menu });
      if (!r.ok) throw new Error(r.error);
      if (E.seatOn && price !== E.settingsPrice) { E.settingsPrice = price; store.set(SEAT_KEY, price); fb.saveSettings({ seatFee:price }).catch(() => {}); }   /* 席料の単価を次回のために覚える */
      E.sending = false; hide('stEntry');
      snack(`卓${r.table}に追加しました${pp ? `。飲み放題を始めました(${pp.min}分)` : ''}${r.opened ? '(空席だったので利用中にしました)' : ''}`);
      onAdded(r);
    } catch (er) {
      E.sending = false; renderEntry();
      $('stErr').hidden = false; $('stErr').textContent = er && er.message && !/^[a-z-]+$/.test(er.message) ? er.message : '送信できませんでした。通信状況を確認して、もう一度押してください。';
    }
  }

  /* 飲み放題の延長(分)・終了(0) */
  async function nomiChange(addMin){
    const t = E.tables.find(x => x.id === E.tableId), nm = nomiOf(t); if (!nm) return;
    const until = addMin ? Math.max(nm.until, Date.now()) + addMin * 60000 : Date.now();
    try { await (await fbp).setNomiUntil(t.id, until); snack(addMin ? `卓${t.name}の飲み放題を${addMin}分延長しました(${hm(until)}まで)` : `卓${t.name}の飲み放題を終了しました`); }
    catch (er) { snack('変更できませんでした。通信状況を確認してください。'); }
  }
  setInterval(() => { if ($('stEntry') && !$('stEntry').hidden && E.tab === 'seat') renderEntry(); }, 30000);

  /* ---------- 売切の設定 ---------- */
  function openSold(){ mount(); show('stSold'); renderSold(); }
  function renderSold(){
    if (!$('stSold') || $('stSold').hidden) return;
    const list = E.menuAll.filter(m => !m.hidden);
    const cats = [...new Set(list.map(m => m.cat || 'その他'))], soldN = list.filter(m => m.sold).length;
    if (SD.cat !== '__sold' && (!SD.cat || !cats.includes(SD.cat))) SD.cat = cats[0] || null;
    $('stSCats').innerHTML = `<button class="st-chip" data-scat="__sold" aria-pressed="${SD.cat === '__sold'}">売切中<small>${soldN}</small></button>`
      + cats.map(c => `<button class="st-chip" data-scat="${esc(c)}" aria-pressed="${c === SD.cat}">${esc(c)}</button>`).join('');
    const items = SD.cat === '__sold' ? list.filter(m => m.sold) : list.filter(m => (m.cat || 'その他') === SD.cat);
    $('stSMenu').innerHTML = items.map(m => `<button class="st-mi${m.sold ? ' soldout' : ''}${SD.busy.has(m.id) ? ' busy' : ''}" data-sold="${esc(m.id)}"${SD.busy.has(m.id) ? ' disabled' : ''}>
        <b>${esc(m.name)}</b><em>${m.sold ? '売切' : '販売中'}</em></button>`).join('')
      || `<p class="st-lead">${SD.cat === '__sold' ? '売切中の商品はありません。' : '商品がありません。'}</p>`;
  }

  /* ---------- 卓の案内 ---------- */
  function openGuide(){ mount(); armed = null; show('stGuide'); renderGuide(); if (fbp) fbp.then(fb => fb.getSettings()).then(loadFees).catch(() => {}); }
  /* 夜(2番目以降の営業)は、案内のときに客数とご利用を必ず選ぶ */
  const needInfo = () => typeof E.mode === 'number' && E.mode >= 1;
  const partName = () => ((E.parts || [])[E.mode] || {}).name || '夜';
  function renderGuide(){
    if (!$('stGuide') || $('stGuide').hidden) return;
    const open = E.tables.filter(t => t.open).length;
    $('stGSum').innerHTML = `<span>利用中<b>${open}</b></span><span>空席<b>${E.tables.length - open}</b></span>${needInfo() ? `<span style="font-size:13px">${esc(partName())}の営業中:案内するときに人数とご利用を選びます</span>` : ''}`;
    $('stMvBar').hidden = !MV.on; $('stMvBtn').hidden = MV.on;
    if (MV.on) { const f = E.tables.find(x => x.id === MV.from); $('stMvTxt').textContent = MV.busy ? '移動しています…' : f ? `卓${f.name} のお客様を、どの空席に移しますか？(空席を押してください)` : '移動するお客様の卓(利用中)を押してください'; }
    const mvc = t => !MV.on ? '' : MV.from === t.id ? ' mvsrc' : (MV.from ? t.open : !t.open) ? ' mvdim' : '';
    $('stGrid').innerHTML = E.tables.length ? E.tables.map(t => `<button class="st-tcell${t.open ? ' open' : ''}${armed === t.id && !MV.on ? ' armed' : ''}${mvc(t)}" data-t="${esc(t.id)}">
        <b>${esc(t.name)}</b><span>${t.open ? '利用中' : '空席'}</span>${t.open && t.guests && t.guestsSession === t.session ? `<small>${t.guests}名・${esc(t.style || '')}</small>` : ''}
 ${!MV.on && blockedT(t) ? '<small style="color:#b45309">前のお客様ブロック中</small>' : ''}
        <em>${MV.on ? (MV.from === t.id ? '移動するお客様' : MV.from ? (t.open ? '' : '押すとここへ移動') : (t.open ? '押して選ぶ' : '')) : t.open ? (armed === t.id ? 'もう一度押すと空席に' : '押すと空席に戻す') : '押して案内する'}</em></button>`).join('')
      : '<p class="st-lead">卓がまだ登録されていません。QRコード作成ページで卓を追加してください。</p>';
    /* 前のお客様が同じ卓にもう一度座ったときなど、スタッフが再入店を許可する */
    const bl = MV.on ? [] : E.tables.filter(t => t.open && blockedT(t));
    let box = $('stReentry'); if (!box) { box = document.createElement('div'); box.id = 'stReentry'; box.style.cssText = 'margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center'; $('stGrid').after(box); }
    box.innerHTML = bl.length ? `<span style="font-size:13px;width:100%">前回お会計したお客様は、この卓の今の来店では注文できません。同じお客様がまた座ったときは許可してください。</span>` + bl.map(t => `<button class="st-chip" data-reentry="${esc(t.id)}" style="padding:8px 12px;border-radius:999px;border:1px solid #b45309;background:#fff7ed;color:#92400e;font-weight:700">卓${esc(t.name)} 前のお客様を許可</button>`).join('') : '';
    box.querySelectorAll('[data-reentry]').forEach(bt => bt.onclick = async () => { bt.disabled = true;
      try { const fb = await fbp; await fb.allowReentry(bt.dataset.reentry); snack('許可しました。前のお客様もこの卓から注文できます。'); } catch (er) { bt.disabled = false; snack('変更できませんでした。通信状況を確認してください。'); } });
  }
  const msOf = v => !v ? 0 : typeof v === "number" ? v : v.toMillis ? v.toMillis() : 0;
  const blockedT = t => Array.isArray(t.prevUids) && t.prevUids.length > 0 && Date.now() < msOf(t.prevUntil);
  async function guideTap(id){
    const t = E.tables.find(x => x.id === id); if (!t) return;
    const fb = await fbp;
    if (MV.on) {   /* 席移動 */
      if (MV.busy) return;
      if (!MV.from || t.open) { if (!t.open) return snack('移動するお客様の卓(利用中)を先に押してください。'); MV.from = MV.from === t.id ? null : t.id; return renderGuide(); }
      const f = E.tables.find(x => x.id === MV.from); MV.busy = true; renderGuide();
      try { const r = await fb.moveTable(MV.from, t.id); if (!r.ok) { snack(r.error); MV.busy = false; return renderGuide(); }
        snack(`卓${r.from} → 卓${r.to} に移動しました。注文(${r.count}件)と飲み放題・人数も移しました。お客様の画面も自動で切り替わります。`); Object.assign(MV, { on:false, from:null }); }
      catch (er) { console.error(er); snack('移動できませんでした。通信状況を確認してください。'); }
      MV.busy = false; renderGuide(); return;
    }
    try {
      if (!t.open && needInfo()) { openGNew(t); return; }
      if (!t.open) { await fb.openTable(t.id); snack(`卓${t.name}を案内しました。お客様がQRコードから注文できます。`); }
      else if (armed !== t.id) { armed = t.id; renderGuide(); setTimeout(() => { if (armed === t.id) { armed = null; renderGuide(); } }, 5000); }
      else { armed = null; await fb.closeTable(t.id); snack(`卓${t.name}を空席に戻しました。この卓からは注文できません。`); }
    } catch (er) { snack('変更できませんでした。通信状況を確認してください。'); }
  }

  function openGNew(t){
    Object.assign(G, { id:t.id, n:0, plan:'', price:String(E.settingsPrice ?? store.get(SEAT_KEY, CFG.SEAT_FEE ?? '')), busy:false });
    $('stGNewT').textContent = `卓 ${t.name} に案内`; $('stGNew').hidden = false; renderGNew();
  }
  function gPlan(){
    const [k, id] = G.plan.split(':');
    if (k === 'ala') return { kind:'ala', name:'アラカルト', price:Number(G.price) || 0 };
    if (k === 'c') { const c = E.courses.find(x => x.id === id); return c ? { kind:'c', ...c } : null; }
    if (k === 'n') { const p = E.plans.find(x => x.id === id); return p ? { kind:'n', ...p } : null; }
    return null;
  }
  function renderGNew(){
    if (!$('stGNew') || $('stGNew').hidden) return;
    $('stGN').innerHTML = Array.from({ length:8 }, (_, i) => `<button class="st-chip" data-gn="${i + 1}" aria-pressed="${G.n === i + 1}">${i + 1}名</button>`).join('')
      + `<span class="st-stepper" style="margin-left:6px"><button data-gstep="-1" aria-label="減らす">−</button><output>${G.n || '-'}</output><button data-gstep="1" aria-label="増やす">＋</button></span>`;
    const chip = (v, label, sub) => `<button class="st-chip" data-gp="${esc(v)}" aria-pressed="${G.plan === v}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`;
    const food = E.courses.filter(c => !c.nomi), combo = E.courses.filter(c => c.nomi);
    const sec = (title, inner) => inner ? `<div><p class="st-lead" style="margin:0 0 6px">${title}</p><div class="st-chips">${inner}</div></div>` : '';
    $('stGPlans').innerHTML = sec('アラカルト(席料がかかります)', chip('ala', 'アラカルト', `席料 ${G.price === '' ? '未設定' : yen(Number(G.price)) + '/人'}`))
      + (G.plan === 'ala' ? `<label style="display:flex;align-items:center;gap:8px;font-size:14px">席料 1人あたり(${TXS})<input id="stGPrice" inputmode="numeric" value="${esc(G.price)}" style="width:100px;min-height:42px;font-size:16px;text-align:right">円</label>` : '')
      + sec('フードコース', food.map(c => chip('c:' + c.id, esc(c.name), yen(c.price) + '/人')).join(''))
      + sec('飲み放題', E.plans.map(p => chip('n:' + p.id, esc(p.name), `${yen(p.price)}/人・${p.min}分`)).join(''))
      + sec('飲み放題付きコース', combo.map(c => chip('c:' + c.id, esc(c.name), `${yen(c.price)}/人・飲み放題${c.min || 90}分`)).join(''))
      + (E.courses.length || E.plans.length ? '' : '<p class="st-lead">コース・飲み放題はメニュー管理の「コース・飲み放題」で登録できます。</p>');
    const p = gPlan();
    $('stGNeedN').hidden = G.n > 0; $('stGNeedP').hidden = !!p;
    $('stGSumTxt').innerHTML = G.n && p ? `${G.n}名・${esc(p.name)}<br><b>${yen(p.price * G.n)}</b>(${TXS})が自動で入ります` : '人数とご利用を選ぶと案内できます';
    $('stGGo').disabled = G.busy || !G.n || !p || (p.kind === 'ala' && String(G.price).trim() === '');
    $('stGGo').textContent = G.busy ? '案内しています…' : '案内する';
  }
  async function gGo(){
    const p = gPlan(), t = E.tables.find(x => x.id === G.id); if (!p || !G.n || !t) return;
    G.busy = true; renderGNew();
    const fb = await fbp;
    try {
      if (p.kind === 'ala' && p.price !== E.settingsPrice) { E.settingsPrice = p.price; store.set(SEAT_KEY, p.price); fb.saveSettings({ seatFee:p.price }).catch(() => {}); }
      const r = await fb.staffOrder({ tableId:t.id, items:[], menu:[], guests:G.n, style:p.name,
        seat:p.kind === 'ala' ? { qty:G.n, price:p.price } : null, course:p.kind === 'c' ? { ...p, qty:G.n } : null, nomi:p.kind === 'n' ? { ...p, qty:G.n } : null });
      if (!r.ok) throw new Error(r.error);
      $('stGNew').hidden = true; G.busy = false;
      snack(`卓${t.name}に${G.n}名(${p.name})を案内しました。${p.kind === 'n' || p.nomi ? `飲み放題(${p.min || 90}分)を始めました。` : ''}`);
      onAdded();
    } catch (er) { G.busy = false; renderGNew(); snack('案内できませんでした。通信状況を確認してください。'); }
  }

  /* ---------- 操作 ---------- */
  function bind(){
    $('stEntry').addEventListener('click', e => {
      const g = sel => e.target.closest(sel);
      if (g('[data-st-close]')) return hide('stEntry');
      if (g('[data-etable]')) E.tableId = g('[data-etable]').dataset.etable;
      else if (g('[data-tab]')) { E.tab = g('[data-tab]').dataset.tab; if (E.tab === 'seat') E.seatOn = true; }
      else if (g('[data-ecat]')) E.cat = g('[data-ecat]').dataset.ecat;
      else if (g('[data-eitem]')) { const id = g('[data-eitem]').dataset.eitem, m = E.menu.find(x => x.id === id);
        if (m && eGroups(m).length) E.pick = { id, sel:{} }; else eAdd(id, []); }
      else if (g('[data-eq]')) { const b = g('[data-eq]'), x = E.cart.get(b.dataset.eq); if (x) { const q = x.qty + Number(b.dataset.d); if (q > 0) x.qty = Math.min(q, 99); else E.cart.delete(b.dataset.eq); } }
      else if (g('[data-pg]')) {
        const b = g('[data-pg]'), gi = +b.dataset.pg, ci = +b.dataset.pc, grp = eGroups(E.menu.find(m => m.id === E.pick.id))[gi], cur = E.pick.sel[gi] || [];
        E.pick.sel[gi] = grp.multi ? (cur.includes(ci) ? cur.filter(v => v !== ci) : [...cur, ci]) : (cur[0] === ci && grp.required === false ? [] : [ci]);
      }
      else if (g('[data-pcancel]')) E.pick = null;
      else if (g('[data-padd]')) {
        const m = E.menu.find(x => x.id === E.pick.id), gs = eGroups(m);
        const miss = gs.find((grp, gi) => grp.required !== false && !(E.pick.sel[gi] || []).length);
        if (miss) { $('stErr').hidden = false; $('stErr').textContent = `「${miss.name}」を選んでください。`; return; }
        $('stErr').hidden = true;
        eAdd(m.id, gs.flatMap((grp, gi) => (E.pick.sel[gi] || []).sort((a, b) => a - b).map(ci => grp.choices[ci]))); E.pick = null;
      }
      else if (g('[data-seat]')) E.seatN = Math.max(1, Math.min(99, E.seatN + Number(g('[data-seat]').dataset.seat)));
      else if (g('[data-course]')) E.course = g('[data-course]').dataset.course || null;
      else if (g('[data-plan]')) E.plan = g('[data-plan]').dataset.plan || null;
      else if (g('[data-nomiext]') || g('[data-nomiend]')) { nomiChange(g('[data-nomiext]') ? Number(g('[data-nomiext]').dataset.nomiext) : 0); return; }
      else return;
      renderEntry();
    });
    $('stSeatPrice').addEventListener('input', e => { E.seatPrice = e.target.value.replace(/[０-９]/g, d => '０１２３４５６７８９'.indexOf(d)).replace(/[^\d]/g, ''); e.target.value = E.seatPrice; renderEntry(); });
    $('stSeatOn').addEventListener('change', e => { E.seatOn = e.target.checked; renderEntry(); });
    $('stSend').addEventListener('click', send);
    $('stSold').addEventListener('click', async e => {
      if (e.target.closest('[data-st-close]')) return hide('stSold');
      const c = e.target.closest('[data-scat]'); if (c) { SD.cat = c.dataset.scat; return renderSold(); }
      const b = e.target.closest('[data-sold]'); if (!b) return;
      const m = E.menuAll.find(x => x.id === b.dataset.sold); if (!m || SD.busy.has(m.id)) return;
      SD.busy.add(m.id); renderSold();
      try { await (await fbp).setSold(m.id, !m.sold); snack(`「${m.name}」を${m.sold ? '販売中' : '売切'}にしました`); }
      catch (er) { snack('変更できませんでした。通信状況を確認して、もう一度押してください。'); }
      SD.busy.delete(m.id); renderSold();
    });
    $('stGNew').addEventListener('click', e => {
      const g = s => e.target.closest(s);
      if (e.target === $('stGNew') || g('[data-gcancel]')) { $('stGNew').hidden = true; return; }
      if (g('[data-gn]')) G.n = Number(g('[data-gn]').dataset.gn);
      else if (g('[data-gstep]')) G.n = Math.max(1, Math.min(99, (G.n || 0) + Number(g('[data-gstep]').dataset.gstep)));
      else if (g('[data-gp]')) G.plan = g('[data-gp]').dataset.gp;
      else if (g('#stGGo')) return gGo();
      else return;
      renderGNew();
    });
    $('stGNew').addEventListener('input', e => { if (e.target.id !== 'stGPrice') return; G.price = e.target.value.replace(/[０-９]/g, d => '０１２３４５６７８９'.indexOf(d)).replace(/[^\d]/g, ''); e.target.value = G.price;
      const keep = e.target.selectionStart; renderGNew(); const el = $('stGPrice'); if (el) { el.focus(); el.setSelectionRange(keep, keep); } });
    $('stGuide').addEventListener('click', e => {
      if (e.target.closest('#stMvBtn')) { Object.assign(MV, { on:true, from:null }); armed = null; return renderGuide(); }
      if (e.target.closest('#stMvCancel')) { Object.assign(MV, { on:false, from:null }); return renderGuide(); }
      if (e.target.closest('[data-st-close]')) { Object.assign(MV, { on:false, from:null }); return hide('stGuide'); }
      const b = e.target.closest('[data-t]'); if (b) guideTap(b.dataset.t);
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('stGNew').hidden) { e.stopImmediatePropagation(); $('stGNew').hidden = true; return; }
      const top = ['stEntry', 'stSold', 'stGuide'].find(id => !$(id).hidden);
      if (top) { e.stopImmediatePropagation(); hide(top); }
    }, true);
  }

  /* ---------- 起動(スタッフのログイン後に1回) ---------- */
  async function init(opts){
    fbp = opts.fbp; snack = opts.snack || snack; onAdded = opts.onAdded || onAdded;
    mount();
    if (started) return; started = true;
    const fb = await fbp;
    fb.watchTables(list => { E.tables = list; renderEntry(); renderGuide(); tablesCbs.forEach(cb => cb(list)); });
    /* 今の営業(昼・夜)の商品だけを出す */
    fb.watchMenu(list => { E.mode = list.mode; const cur = list.filter(m => fb.inMode(m, list.mode)); E.menuAll = cur; E.menu = cur.filter(m => !m.hidden); renderEntry(); renderSold(); renderGuide(); });
    fb.getSettings().then(loadFees).catch(() => {});
  }
  window.StaffTools = { init, openEntry, openSold, openGuide, onTables:cb => { tablesCbs.push(cb); if (E.tables.length) cb(E.tables); }, tables:() => E.tables };
})();
