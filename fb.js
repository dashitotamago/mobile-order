/* モバイルオーダー Firebase 接続部分(注文・厨房・会計・管理の4画面で共通)
 * config.js に FIREBASE が設定されているときだけ読み込まれます。 */
const V = '13.3.0';
const SDK = 'https://www.gstatic.com/firebasejs/' + V + '/';
const [{ initializeApp }, A, F] = await Promise.all([
  import(SDK + 'firebase-app.js'),
  import(SDK + 'firebase-auth.js'),
  import(SDK + 'firebase-firestore.js')
]);

const CFG = window.MO_CONFIG || {};
const VER = '1224a';   /* 画面のエラー表示に出す版(新しいファイルが届いているかの確認用) */
const app = initializeApp(CFG.FIREBASE);
const auth = A.getAuth(app);
let db;
try {   /* 端末に保存して、2回目以降はすぐ表示する */
  /* 通信の方式を自動で選ぶ(お店のWi-Fiが常時接続を通さないときは、別の方式に切り替える) */
  db = F.initializeFirestore(app, { experimentalAutoDetectLongPolling: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
} catch (e) {
  db = F.initializeFirestore(app, { experimentalAutoDetectLongPolling: true, localCache: F.memoryLocalCache() });
}

const LINES = F.collection(db, 'lines');
const MENU = F.doc(db, 'config', 'menu');
const MENU_PREV = F.doc(db, 'config', 'menu_prev');
const TABLES = F.collection(db, 'tables');
const CHUNK = 10;   /* 1回の書き込みで送る明細の数(セキュリティルールの照合回数の上限に合わせる) */

/* 電波が切れていると書き込みの完了を待ち続けてしまうので、一定時間で「通信できない」扱いにする
   (書き込み自体は端末に残り、電波が戻ると自動で送られる) */
const timeout = (p, t = 15000) => Promise.race([p, new Promise((_, ng) => setTimeout(() => ng({ code: 'unavailable' }), t))]);
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const ms = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : (v ? Number(v) : Date.now());
const err = e => {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return 'permission';
  if (c.includes('unavailable') || c.includes('deadline') || c.includes('network')) return 'network';
  if (c.includes('wrong-password') || c.includes('invalid-credential') || c.includes('user-not-found') || c.includes('invalid-email')) return 'login';
  if (c.includes('too-many-requests')) return 'many';
  return c || 'unknown';
};

/* ---------- ログイン ---------- */
const authReady = new Promise(ok => { const off = A.onAuthStateChanged(auth, () => { off(); ok(); }); });
async function anon() {   /* お客様は自動で匿名ログイン(誰の注文かを区別するため) */
  await authReady;
  if (!auth.currentUser) await A.signInAnonymously(auth);
  return auth.currentUser;
}
function watchStaff(cb) {
  return A.onAuthStateChanged(auth, u => cb(u && !u.isAnonymous ? { email: u.email } : null));
}
async function login(email, pass) {
  try { await A.signInWithEmailAndPassword(auth, String(email).trim(), pass); return { ok: true }; }
  catch (e) { return { ok: false, code: err(e) }; }
}
const logout = () => A.signOut(auth);
async function resetPass(email) {
  try { await A.sendPasswordResetEmail(auth, String(email).trim()); return { ok: true }; }
  catch (e) { return { ok: false, code: err(e) }; }
}
async function idToken() { await authReady; return auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.getIdToken() : ''; }
const staffEmail = () => auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.email : '';

/* ---------- LINEログイン・顧客情報 ----------
 * お客様はLINEでログインし、GASが確認して発行した鍵(カスタムトークン)でFirebaseにログインする。
 * 顧客情報は customers/{お客様ID} に保存し、本人とスタッフだけが読める。 */
const CUSTOMERS = F.collection(db, 'customers');
async function signInLine(token) { await authReady; const c = await A.signInWithCustomToken(auth, token); return c.user.uid; }
const myUid = () => auth.currentUser ? auth.currentUser.uid : '';
const isLineUser = () => !!auth.currentUser && /^line_/.test(auth.currentUser.uid);
async function getCustomer(uid) { const s = await timeout(F.getDoc(F.doc(CUSTOMERS, uid))); return s.exists() ? s.data() : null; }
async function createCustomer(uid, data) {
  await timeout(F.setDoc(F.doc(CUSTOMERS, uid), { ...data, visits: 0, spent: 0, lastSession: '', lastVisitAt: null, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() }));
  return { ok: true };
}
/* 来店ごとのアンケート(利用動機・再来店のきっかけ)。visits/{uid}_{来店の区切り} に1回だけ保存 */
const VISITS = F.collection(db, 'visits');
async function getVisitAns(uid, session) { const s = await timeout(F.getDoc(F.doc(VISITS, uid + '_' + session))); return s.exists() ? s.data() : null; }
async function saveVisitAns(uid, session, { purpose = '', reasons = [], first = false, part = null }) {
  await timeout(F.setDoc(F.doc(VISITS, uid + '_' + session), { uid, session, purpose: String(purpose).slice(0, 40), reasons: reasons.slice(0, 12).map(r => String(r).slice(0, 40)), first: !!first, part: Number.isInteger(part) ? part : -1, at: F.serverTimestamp() }));
  return { ok: true };
}
async function getVisitAnswers(from, to) {   /* スタッフ用:期間の回答 */
  const s = await timeout(F.getDocs(F.query(VISITS, F.where('at', '>=', F.Timestamp.fromMillis(from)), F.where('at', '<', F.Timestamp.fromMillis(to)))), 30000);
  return s.docs.map(d => { const x = d.data(); return { ...x, at: ms(x.at) }; });
}
async function updateProfile(uid, data) { await timeout(F.updateDoc(F.doc(CUSTOMERS, uid), { ...data, updatedAt: F.serverTimestamp() })); return { ok: true }; }
/* 注文のたびに呼ぶ:来店(卓の区切り)が新しければ来店回数を1増やし、注文額を足す */
async function recordOrder(uid, { session, amount, part }) {
  const ref = F.doc(CUSTOMERS, uid), cur = await F.getDoc(ref).catch(() => null);
  if (!cur || !cur.exists()) return;
  const d = { spent: F.increment(Math.max(0, Math.round(amount) || 0)), updatedAt: F.serverTimestamp() };
  if (cur.data().lastSession !== session) {
    Object.assign(d, { visits: F.increment(1), lastSession: session, lastVisitAt: F.serverTimestamp() });
    if (Number.isInteger(part) && part >= 0 && part < 10) d['pv.' + part] = F.increment(1);   // どの営業(昼・夜)に来たか
    d['vh.' + new Date(Date.now() + 9 * 3600e3).getUTCHours()] = F.increment(1);   // 何時に来たか(日本時間)
  }
  await timeout(F.updateDoc(ref, d)).catch(() => {});
}
function watchCustomers(cb, onErr) {
  return F.onSnapshot(CUSTOMERS, s => cb(s.docs.map(d => { const x = d.data({ serverTimestamps: 'estimate' });
    return { uid: d.id, ...x, createdAt: x.createdAt ? ms(x.createdAt) : 0, lastVisitAt: x.lastVisitAt ? ms(x.lastVisitAt) : 0, consentAt: x.consentAt ? ms(x.consentAt) : 0 }; })),
    e => onErr && onErr(err(e)));
}
/* ある顧客の注文明細(よく頼む商品を出すため) */
async function customerLines(uid) {
  const s = await timeout(F.getDocs(F.query(LINES, F.where('uid', '==', uid))), 20000);
  return s.docs.map(toLine).filter(l => !l.call && !l.seat && !l.fee);
}

/* リアルタイム受信の共通処理。
   サーバーとつながった/切れたという変化も受け取り(includeMetadataChanges)、
   端末に残っている内容だけの状態が6秒以上続いたときだけ「通信できません」と知らせる
   (起動直後の一瞬や、つながり直した後に表示が残り続けないように) */
function live(ref, map, cb, onErr) {
  let cached = false, t = null, last;
  const emit = () => cb(last, cached);
  const off = F.onSnapshot(ref, { includeMetadataChanges: true }, s => {
    last = map(s);
    if (s.metadata.fromCache) { if (!t && !cached) t = setTimeout(() => { t = null; cached = true; emit(); }, 6000); }
    else { clearTimeout(t); t = null; cached = false; }
    emit();
  }, e => onErr && onErr(err(e)));
  return () => { clearTimeout(t); off(); };
}

/* ---------- メニュー ---------- */
/* 今の営業(昼・夜など)。メニューの list に mode(番号)と shop(その営業の店名)を付けて渡す */
function watchMenu(cb, onErr) {
  return live(MENU, s => { const d = s.exists() ? s.data() : {}, list = (d.list || []).slice(); list.mode = typeof d.mode === 'number' ? d.mode : null; list.shop = d.shop || ''; return list; }, cb, onErr);
}
/* 商品が今の営業で出るか(出す営業を選んでいない商品は、どの営業でも出る) */
const inMode = (m, mode) => mode == null || !Array.isArray(m.parts) || !m.parts.length || m.parts.includes(mode);
async function getMenu() {
  const s = await F.getDoc(MENU);
  return s.exists() ? (s.data().list || []) : [];
}
/* 営業日(この時刻より前は前日扱い)。売切は営業日が変わると自動で解除する */
const DAY0 = Math.min(Math.max(Number(CFG.DAY_START_HOUR ?? 4) || 0, 0), 12);
const bizDay = () => { const d = new Date(Date.now() - DAY0 * 3600e3); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
/* nm = 飲み放題で頼める(飲み放題の対象で売り切れでない。非表示・営業に関係なく頼める) */
/* 飲み放題で0円になる商品:メニュー管理で「飲み放題」にチェックした商品だけ */
const nomiOK = m => !m.sold && !!m.nomi;
const pmap = (list, mode) => { const p = {}; list.forEach(m => { p[m.id] = { n: m.name, pr: m.price, ok: !m.sold && !m.hidden && inMode(m, mode), nm: nomiOK(m) }; }); return p; };
const withDay = (m, sold, day) => { const x = { ...m, sold }; if (sold) x.soldDay = day; else delete x.soldDay; return x; };
/* 1品の売り切れを切り替える(ホール画面から)。同時に他の端末が保存しても消えないよう、最新のメニューを読んでから書く */
async function setSold(id, sold) {
  await timeout(F.runTransaction(db, async tx => {
    const s = await tx.get(MENU); if (!s.exists()) throw new Error('メニューがありません');
    const list = (s.data().list || []).map(m => m.id === id ? withDay(m, sold, bizDay()) : m);
    tx.set(MENU, { ...s.data(), list, p: pmap(list, s.data().mode), updatedAt: F.serverTimestamp(), updatedBy: staffEmail() });
  }));
  return { ok: true };
}
/* 営業(昼・夜など)を切り替える(会計画面から)。お客様の注文画面のメニューと店名がすぐ切り替わり、
   ほかの営業の商品は注文できなくなる(スタッフの入力はできる) */
async function setMode(mode, shop) {
  await timeout(F.runTransaction(db, async tx => {
    const s = await tx.get(MENU); if (!s.exists()) throw new Error('メニューがありません');
    const list = s.data().list || [];
    tx.set(MENU, { ...s.data(), mode, shop: shop || '', p: pmap(list, mode), updatedAt: F.serverTimestamp(), updatedBy: staffEmail() });
  }));
  return { ok: true };
}
/* 前の営業日までに売切にした商品を販売中に戻す(スタッフの画面を開いたときと、開いている間10分ごとに実行) */
async function clearOldSold() {
  const today = bizDay();
  const cur = await F.getDoc(MENU).catch(() => null);
  if (!cur || !cur.exists() || !(cur.data().list || []).some(m => m.sold && m.soldDay !== today)) return { ok: true, cleared: 0 };
  let cleared = 0;
  await timeout(F.runTransaction(db, async tx => {
    const s = await tx.get(MENU); if (!s.exists()) return;
    cleared = 0;
    const list = (s.data().list || []).map(m => {
      if (!m.sold || m.soldDay === today) return m;
      if (!m.soldDay) return withDay(m, true, today);   /* 日付のない古い売切は、今日の売切として扱う(明日解除) */
      cleared++; return withDay(m, false);
    });
    tx.set(MENU, { ...s.data(), list, p: pmap(list, s.data().mode), updatedAt: F.serverTimestamp(), updatedBy: staffEmail() });
  }));
  return { ok: true, cleared };
}
async function saveMenu(list) {
  const old = await F.getDoc(MENU);
  /* 売切の日付を引き継ぐ(メニュー管理で新しく売切にした商品は今日の日付) */
  const days = new Map(old.exists() ? (old.data().list || []).filter(m => m.sold && m.soldDay).map(m => [String(m.id), m.soldDay]) : []);
  list = list.map(m => withDay(m, !!m.sold, days.get(String(m.id)) || bizDay()));
  const od = old.exists() ? old.data() : {}, mode = typeof od.mode === 'number' ? od.mode : null;
  const p = pmap(list, mode);
  const b = F.writeBatch(db);
  if (old.exists()) b.set(MENU_PREV, { ...old.data(), savedAt: F.serverTimestamp() });   /* 直前の内容を控えておく */
  b.set(MENU, { list, p, mode, shop: od.shop || '', updatedAt: F.serverTimestamp(), updatedBy: staffEmail() });
  await timeout(b.commit());
  return { ok: true, count: list.length };
}

/* ---------- 卓(QRコード) ----------
 * 卓ごとに固定のIDを持ち、QRコードはそのIDを指す(一度作ったQRはずっと使える)。
 * 卓には「来店ごとの区切り(session)」があり、会計済にすると新しい区切りに切り替わる。
 * 注文は今の区切りに対してだけ受け付けるので、会計後に前のお客様の画面から注文が入ることはない。 */
const tableId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
function watchTable(id, cb, onErr) {
  return live(F.doc(TABLES, id), s => { if (!s.exists()) return null; const x = s.data();
    return { id, name: x.name, session: x.session, open: x.open === true, movedTo: x.movedTo || '', movedSession: x.movedSession || '', nomiUntil: x.nomiUntil ? ms(x.nomiUntil) : 0, nomiSession: x.nomiSession || '', nomiName: x.nomiName || '', courseSession: x.courseSession || '', courseName: x.courseName || '', prevUids: Array.isArray(x.prevUids) ? x.prevUids : [], prevUntil: x.prevUntil ? ms(x.prevUntil) : 0 }; }, cb, onErr);
}
function watchTables(cb, onErr) {
  return F.onSnapshot(TABLES, s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name), 'ja', { numeric: true }))),
    e => onErr && onErr(err(e)));
}
async function addTable(name, order) {
  const id = tableId();
  await timeout(F.setDoc(F.doc(TABLES, id), { name, order, session: rid(), open: false, createdAt: F.serverTimestamp() }));
  return { ok: true, id };
}
async function deleteTable(id) { await timeout(F.deleteDoc(F.doc(TABLES, id))); return { ok: true }; }
async function renameTable(id, name) { await timeout(F.updateDoc(F.doc(TABLES, id), { name })); return { ok: true }; }
/* 卓を案内する(利用中にして、新しい来店の区切りを作る)/閉じる(空席に戻して注文を止める) */
/* 前のお客様の再入店ブロック:会計済・空席に戻したとき、その来店で注文したお客様は一定時間この卓の次の来店に入れない
   (LINEの履歴からURLを開き直して、次のお客様の席で注文するのを防ぐ。スタッフが許可すれば入れる) */
const REENTRY_H = Number(CFG.REENTRY_BLOCK_HOURS ?? 12);
async function sessionUids(tableId, session) {
  if (!session) return [];
  const s = await timeout(F.getDocs(F.query(LINES, F.where('tableId', '==', tableId), F.where('session', '==', session))));
  const me = auth.currentUser && auth.currentUser.uid;
  return [...new Set(s.docs.map(d => d.data().uid).filter(u => u && u !== me))].slice(0, 40);
}
async function blockFields(tableId, oldSession) {
  const uids = REENTRY_H > 0 ? await sessionUids(tableId, oldSession).catch(() => []) : [];
  return uids.length ? { prevUids: uids, prevUntil: F.Timestamp.fromMillis(Date.now() + REENTRY_H * 3600e3) } : { prevUids: [], prevUntil: null };
}
/* 会計済・空席にしたとき、まだ出していないコースの料理を取り消す(あとから厨房に出てこないように) */
async function finishCourse(tableId, session) {
  if (!session) return;
  const s = await timeout(F.getDocs(F.query(LINES, F.where('session', '==', session), F.where('cooked', '==', false))));
  const refs = s.docs.filter(d => d.data().kind === 'cdish' && d.data().tableId === tableId).map(d => F.doc(LINES, d.id));
  if (!refs.length) return;
  const b = F.writeBatch(db); refs.slice(0, 400).forEach(r => b.update(r, { cooked: true, served: true })); await timeout(b.commit());
}
async function tableSession(id) { const s = await timeout(F.getDoc(F.doc(TABLES, id))); return s.exists() ? s.data().session : ''; }
/* スタッフが前のお客様の再入店を許可する */
async function allowReentry(id) { await timeout(F.updateDoc(F.doc(TABLES, id), { prevUids: [], prevUntil: null })); return { ok: true }; }
async function openTable(id) { await timeout(F.updateDoc(F.doc(TABLES, id), { open: true, session: rid(), openedAt: F.serverTimestamp() })); return { ok: true }; }
async function closeTable(id) { const old = await tableSession(id).catch(() => ''); await finishCourse(id, old).catch(() => {}); const bl = await blockFields(id, old); await timeout(F.updateDoc(F.doc(TABLES, id), { open: false, session: rid(), ...bl })); return { ok: true }; }
/* 席移動:利用中の卓のお客様を空席へ移す。未会計の注文・飲み放題・客数をそのまま引き継ぎ、元の卓は空席にする。
   移動先は元の卓と同じ来店の区切りを使うので、お客様の画面は移動先の卓に自動で切り替わる */
async function moveTable(fromId, toId) {
  if (fromId === toId) return { ok: false, error: '同じ卓です。' };
  const [fs, ts] = await Promise.all([timeout(F.getDoc(F.doc(TABLES, fromId))), timeout(F.getDoc(F.doc(TABLES, toId)))]);
  if (!fs.exists() || !ts.exists()) return { ok: false, error: '卓が見つかりません。' };
  const f = fs.data(), to = ts.data();
  if (f.open !== true) return { ok: false, error: '移動元の卓が利用中ではありません。' };
  if (to.open === true) return { ok: false, error: '移動先の卓が利用中です。空席を選んでください。' };
  const session = f.session;
  const q = await timeout(F.getDocs(F.query(LINES, F.where('session', '==', session))), 20000);
  /* 未会計の注文と、まだ厨房に出していないコースの料理を移す */
  const docs = q.docs.filter(d => { const x = d.data(); return x.tableId === fromId && (x.paid === false || (x.kind === 'cdish' && !x.served)); });
  const refs = docs.map(d => F.doc(LINES, d.id));
  for (let i = 0; i < refs.length; i += 400) {
    const b = F.writeBatch(db);
    refs.slice(i, i + 400).forEach(r => b.update(r, { tableId: toId, table: to.name }));
    await timeout(b.commit(), 20000);
  }
  const carry = {};
  ['nomiSession', 'nomiName', 'nomiStart', 'nomiUntil', 'guests', 'style', 'guestsSession', 'courseSession', 'courseName'].forEach(k => { const v = f[k]; if (v !== undefined) carry[k] = v && typeof v.toMillis === 'function' ? F.Timestamp.fromMillis(v.toMillis()) : v; });
  const b = F.writeBatch(db);
  b.update(F.doc(TABLES, toId), { ...carry, open: true, session, movedTo: '', movedSession: '' });
  b.update(F.doc(TABLES, fromId), { open: false, session: rid(), movedTo: toId, movedSession: session });
  await timeout(b.commit());
  return { ok: true, from: f.name, to: to.name, count: docs.filter(d => d.data().paid === false).length };
}

/* ---------- 注文(お客様) ---------- */
const FEE_KINDS = ['seat', 'course', 'nomi'];   /* 席料・コース・飲み放題の料金(厨房に出さない) */
function lineDoc(orderId, i, d) {
  return [F.doc(LINES, orderId + '_' + i), {
    kind: d.kind, orderId, table: d.table, tableId: d.tableId, session: d.session, itemId: d.itemId, name: d.name, price: d.price, qty: d.qty, note: d.note || '',
    at: F.serverTimestamp(), uid: auth.currentUser.uid, ...(d.fireAt ? { fireAt: d.fireAt } : {}),
    /* 席料は厨房・ホールに出さないので、最初から調理済・提供済にしておく */
    cooked: FEE_KINDS.includes(d.kind), cookedAt: null, served: FEE_KINDS.includes(d.kind), servedAt: null, paid: d.kind === 'call' || d.kind === 'cdish', paidAt: null, payId: ''
  }];
}

/* ---------- スタッフが入力する注文(口頭で聞いた注文・席料) ----------
 * 空席の卓なら、案内(利用中)にしてから入力する。注文はお客様のスマホからの注文と同じく厨房に表示される。 */
async function staffOrder({ tableId, items = [], seat = null, course = null, nomi = null, guests = 0, style = '', menu = [] }) {
  const ref = F.doc(TABLES, tableId);
  let t = await timeout(F.getDoc(ref));
  if (!t.exists()) return { ok: false, error: 'この卓は登録されていません。' };
  let opened = false;
  if (t.data().open !== true) { await openTable(tableId); t = await timeout(F.getDoc(ref)); opened = true; }
  const { name: table, session } = t.data();
  const byId = new Map(menu.map(m => [m.id, m]));
  const orderId = 's' + rid().replace(/[^A-Za-z0-9]/g, '');
  const docs = [];
  items.forEach(it => { const m = byId.get(it.id); if (!m) return;
    docs.push(lineDoc(orderId, docs.length, { kind: 'item', table, tableId, session, itemId: m.id, name: m.name, price: m.price, qty: it.qty, note: it.note || '' })); });
  if (seat && seat.qty > 0) docs.push(lineDoc(orderId, docs.length, { kind: 'seat', table, tableId, session, itemId: 'SEAT', name: '席料', price: seat.price, qty: seat.qty }));
  /* コース・飲み放題の料金(人数分)。厨房には出さない */
  if (course && course.qty > 0) docs.push(lineDoc(orderId, docs.length, { kind: 'course', table, tableId, session, itemId: 'C_' + course.id, name: String(course.name).slice(0, 40), price: course.price, qty: course.qty }));
  /* コースの料理:メニュー管理で決めた「開始から◯分後」になると厨房に表示される(料金はコース料金に含まれるので0円・会計済扱い) */
  if (course && course.qty > 0 && Array.isArray(course.items)) {
    const t0 = Date.now();
    course.items.filter(x => x && String(x.name || '').trim()).slice(0, 30).forEach((x, j) => docs.push(lineDoc(orderId, docs.length, {
      kind: 'cdish', table, tableId, session, itemId: ('D_' + course.id + '_' + j).slice(0, 60), name: String(x.name).trim().slice(0, 40), price: 0, qty: course.qty,
      note: String(course.name || '').slice(0, 60), fireAt: F.Timestamp.fromMillis(t0 + Math.max(0, Math.min(600, Number(x.at) || 0)) * 60000) })));
  }
  if (nomi && nomi.qty > 0) docs.push(lineDoc(orderId, docs.length, { kind: 'nomi', table, tableId, session, itemId: 'N_' + nomi.id, name: String(nomi.name).slice(0, 40), price: nomi.price, qty: nomi.qty }));
  if (!docs.length) return { ok: false, error: '入力された商品がありません。' };
  for (let i = 0; i < docs.length; i += CHUNK) {
    const b = F.writeBatch(db);
    docs.slice(i, i + CHUNK).forEach(([r, data]) => b.set(r, data));
    await timeout(b.commit());
  }
  /* 飲み放題の開始:今の来店の区切りに対して、終わりの時刻を卓に記録(お客様の画面に飲み放題メニューが出る) */
  /* 飲み放題付きコースも同じく時間を数える */
  const nm = nomi && nomi.qty > 0 ? nomi : course && course.qty > 0 && course.nomi ? course : null;
  const tu = {};
  if (nm) Object.assign(tu, { nomiSession: session, nomiName: String(nm.name).slice(0, 40), nomiStart: F.serverTimestamp(), nomiUntil: F.Timestamp.fromMillis(Date.now() + (Number(nm.min) || 90) * 60000) });
  if (course && course.qty > 0) Object.assign(tu, { courseSession: session, courseName: String(course.name).slice(0, 40) });   /* コース中:お客様の画面にフードを出さない */
  if (guests > 0) Object.assign(tu, { guests: Math.min(99, guests), style: String(style).slice(0, 40), guestsSession: session });   /* 案内したときの客数・プラン */
  if (Object.keys(tu).length) await timeout(F.updateDoc(ref, tu));
  return { ok: true, table, opened, count: docs.length };
}
/* 飲み放題の時間を変える(延長・終了)。終了は until=今 */
async function setNomiUntil(tableId, untilMs) {
  await timeout(F.updateDoc(F.doc(TABLES, tableId), { nomiUntil: F.Timestamp.fromMillis(untilMs) }));
  return { ok: true };
}
/* お店の設定(席料の単価など)。スタッフだけが読み書きできる */
const SETTINGS = F.doc(db, 'config', 'settings');
async function getSettings() { const s = await timeout(F.getDoc(SETTINGS)).catch(() => null); return s && s.exists() ? s.data() : {}; }
async function saveSettings(data) { await timeout(F.setDoc(SETTINGS, data, { merge: true })); return { ok: true }; }
async function placeOrder({ table, tableId, session, orderId, items, menu, retry }) {
  const byId = new Map(menu.map(m => [m.id, m]));
  const unavailable = items.filter(it => { const m = byId.get(it.id); return !m || m.sold || m.hidden; }).map(it => it.id);
  if (unavailable.length) return { ok: false, unavailable };
  try {
    await anon();
    const docs = items.map((it, i) => { const m = byId.get(it.id);
      return m.free ? lineDoc(orderId, i, { kind: 'free', table, tableId, session, itemId: m.base, name: m.name, price: 0, qty: it.qty, note: it.note })   /* 飲み放題(0円) */
        : lineDoc(orderId, i, { kind: 'item', table, tableId, session, itemId: m.id, name: m.name, price: m.price, qty: it.qty, note: it.note }); });
    for (let i = 0; i < docs.length; i += CHUNK) {
      const part = docs.slice(i, i + CHUNK);
      /* 送り直しのときだけ、前回の分が届いていないか確かめる(二重登録の防止)。通常の注文では確認を省いて速く送る */
      if (retry && (await timeout(F.getDoc(part[0][0]), 8000).catch(() => null))?.exists()) continue;
      const b = F.writeBatch(db);
      part.forEach(([ref, data]) => b.set(ref, data));
      await timeout(b.commit());
    }
    return { ok: true };
  } catch (e) {
    const c = err(e);
    if (c === 'permission') {
      /* 会計が済んで区切りが変わっていたら(または空席になっていたら)、その旨を返す */
      const t = await F.getDoc(F.doc(TABLES, tableId)).catch(() => null);
      if (t && (!t.exists() || t.data().session !== session || t.data().open !== true)) return { ok: false, ended: true };
      if (items.some(it => (byId.get(it.id) || {}).free)) { const u = t && t.exists() && t.data().nomiUntil; if (!u || ms(u) <= Date.now() || t.data().nomiSession !== session) return { ok: false, stale: true, error: '飲み放題の時間が終わったため、飲み放題のドリンクは注文できませんでした。カートを確認してください。' }; }
      return { ok: false, stale: true, error: 'メニューが更新されたため注文できませんでした。内容を確認して、もう一度「注文を確定する」を押してください。' };
    }
    throw e;
  }
}
/* スタッフ呼び出し。bill:true のときは「お会計のご依頼」(夜の卓会計) */
async function callStaff({ table, tableId, session, bill }) {
  await anon();
  const itemId = bill ? 'BILL' : 'CALL', name = bill ? 'お会計のご依頼' : 'スタッフ呼び出し';
  const open = await F.getDocs(F.query(LINES, F.where('tableId', '==', tableId), F.where('served', '==', false)));
  if (open.docs.some(d => d.data().kind === 'call' && (d.data().itemId || 'CALL') === itemId)) return { ok: true };
  const [ref, data] = lineDoc('c' + rid(), 0, { kind: 'call', table, tableId, session, itemId, name, price: 0, qty: 1 });
  try { await timeout(F.setDoc(ref, data)); }
  catch (e) { if (err(e) === 'permission') return { ok: false, ended: true }; throw e; }
  return { ok: true };
}

/* ---------- 明細の変換 ---------- */
const BILL_HOURS = 18, PENDING_HOURS = 12;
function toLine(d) {
  const x = d.data({ serverTimestamps: 'estimate' });
  return { lineId: d.id, orderId: x.orderId, uid: x.uid || '', at: ms(x.at), table: x.table, tableId: x.tableId || '', session: x.session || '', id: x.itemId, name: x.name, price: x.price, qty: x.qty,
    note: x.note || '', call: x.kind === 'call', seat: x.kind === 'seat', fee: x.kind === 'course' || x.kind === 'nomi', free: x.kind === 'free', cooked: !!x.cooked, cookedAt: x.cookedAt ? ms(x.cookedAt) : 0,
    served: !!x.served, servedAt: x.servedAt ? ms(x.servedAt) : 0, paid: !!x.paid, paidAt: x.paidAt ? ms(x.paidAt) : 0, payId: x.payId || '',
    cdish: x.kind === 'cdish', fireAt: x.fireAt ? ms(x.fireAt) : 0 };
}
const fresh = (l, h) => Date.now() - l.at < h * 3600e3;

/* お客様の「履歴・会計」(今の来店の区切りの分だけ) */
async function bill({ tableId, session }) {
  await anon();
  const s = await F.getDocs(F.query(LINES, F.where('tableId', '==', tableId), F.where('session', '==', session)));
  const lines = s.docs.map(toLine).filter(l => !l.call && !l.cdish && fresh(l, BILL_HOURS)).sort((a, b) => a.at - b.at);
  return { ok: true, lines, total: lines.reduce((a, l) => a + l.price * l.qty, 0) };
}

/* ---------- 厨房 ---------- */
function watchPending(cb, onErr) {
  return live(F.query(LINES, F.where('served', '==', false)), s => s.docs.map(toLine).filter(l => fresh(l, PENDING_HOURS)), cb, onErr);
}
/* 厨房:まだ調理済にしていない商品 */
function watchKitchen(cb, onErr) {
  return live(F.query(LINES, F.where('cooked', '==', false)), s => s.docs.map(toLine).filter(l => !l.call && !l.served && fresh(l, PENDING_HOURS)), cb, onErr);
}
/* ホール:まだ提供していない商品とスタッフ呼び出し(どれを出すかはホール画面で決める:調理済の商品と「ホールへ直接」の商品) */
function watchHall(cb, onErr) {
  return live(F.query(LINES, F.where('served', '==', false)), s => s.docs.map(toLine).filter(l => !l.seat && !l.fee && fresh(l, PENDING_HOURS)), cb, onErr);
}
async function setCooked(lineId, cooked) {
  await timeout(F.updateDoc(F.doc(LINES, lineId), { cooked, cookedAt: cooked ? F.serverTimestamp() : null }));
  return { ok: true };
}
async function setServed(lineId, served, cookedToo) {   /* cookedToo:厨房を通さない商品は、提供済と同時に調理済にもする */
  await timeout(F.updateDoc(F.doc(LINES, lineId), { served, servedAt: served ? F.serverTimestamp() : null, ...(cookedToo ? { cooked: served, cookedAt: served ? F.serverTimestamp() : null } : {}) }));
  return { ok: true };
}

/* ---------- 会計 ---------- */
function watchUnpaid(cb, onErr) {
  return live(F.query(LINES, F.where('paid', '==', false)), s => s.docs.map(toLine).filter(l => !l.call && fresh(l, BILL_HOURS)), cb, onErr);
}
/* 会計済にする/戻す。sessions に [{id, session}] を渡すと、その卓の区切りも同時に切り替える
   (会計済:新しい区切りにして、前のお客様の画面から注文できなくする / 取り消し:元の区切りに戻す) */
async function setPaid(lineIds, paid, sessions = []) {
  const payId = paid ? rid() : '';
  /* 会計済:今の来店で注文したお客様を、次の来店に入れないようにする / 取り消し:ブロックを外す */
  const bl = {};
  for (const t of sessions) { const old = paid ? await tableSession(t.id).catch(() => '') : '';
    if (paid) await finishCourse(t.id, old).catch(() => {});
    bl[t.id] = paid ? await blockFields(t.id, old) : { prevUids: [], prevUntil: null }; }
  for (let i = 0; i < lineIds.length || (i === 0 && sessions.length); i += 400) {
    const b = F.writeBatch(db);
    lineIds.slice(i, i + 400).forEach(id => b.update(F.doc(LINES, id), { paid, paidAt: paid ? F.serverTimestamp() : null, payId }));
    if (i === 0) sessions.forEach(t => b.update(F.doc(TABLES, t.id), { session: t.session, open: t.open === true, ...bl[t.id] }));
    await timeout(b.commit());
  }
  return { ok: true, payId };
}
const newSession = rid;
/* 支払方法の記録(1回の会計につき1件。現金ならお預り・お釣りも)。会計履歴・レジ締め・freee連携に使う */
const PAYMENTS = F.collection(db, 'payments');
async function recordPayment(payId, d) {
  await timeout(F.setDoc(F.doc(PAYMENTS, payId), { ...d, payId, at: F.serverTimestamp(), by: staffEmail() }));
  return { ok: true };
}
async function deletePayment(payId) { if (payId) await timeout(F.deleteDoc(F.doc(PAYMENTS, payId))); return { ok: true }; }
/* ---------- レジ締め ---------- */
/* closes/{営業日}_{時間帯番号}:1回の締めの内容。cumResets:累計銀行入金をリセットした記録 */
const CLOSES = F.collection(db, 'closes'), RESETS = F.collection(db, 'cumResets');
const tsOut = x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v && typeof v.toMillis === 'function' ? v.toMillis() : v]));
async function getCloses(fromDay, toDayExclusive) {
  const s = await timeout(F.getDocs(F.query(CLOSES, F.where('day', '>=', fromDay), F.where('day', '<', toDayExclusive))), 30000);
  return s.docs.map(d => ({ id: d.id, ...tsOut(d.data()) }));
}
async function saveClose(id, d) {
  await timeout(F.setDoc(F.doc(CLOSES, id), { ...d, savedAt: F.serverTimestamp(), by: staffEmail() }));
  return { ok: true };
}
async function getCumResets() {
  const s = await timeout(F.getDocs(RESETS), 30000);
  return s.docs.map(d => ({ id: d.id, ...tsOut(d.data()) })).sort((a, b) => (a.at || 0) - (b.at || 0));
}
async function addCumReset(d) { const id = rid(); await timeout(F.setDoc(F.doc(RESETS, id), { ...d, at: F.serverTimestamp(), by: staffEmail() })); return { ok: true, id }; }
async function deleteCumReset(id) { await timeout(F.deleteDoc(F.doc(RESETS, id))); return { ok: true }; }

/* LINE配信(セグメント・自動配信・配信履歴)。スタッフだけが読み書きできる */
const toMsAll = x => { const o = { ...x }; Object.keys(o).forEach(k => { if (o[k] && typeof o[k].toMillis === 'function') o[k] = o[k].toMillis(); }); return o; };
function watchColl(name, cb, onErr) {
  return F.onSnapshot(F.collection(db, name), s => cb(s.docs.map(d => ({ id: d.id, ...toMsAll(d.data({ serverTimestamps: 'estimate' })) }))), e => onErr && onErr(err(e)));
}
async function putDoc(name, id, data) {
  const ref = F.doc(db, name, id || Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  await timeout(F.setDoc(ref, { ...data, updatedAt: F.serverTimestamp(), ...(id ? {} : { createdAt: F.serverTimestamp() }) }, { merge: true }));
  return { ok: true, id: ref.id };
}
async function removeDoc(name, id) { await timeout(F.deleteDoc(F.doc(db, name, id))); return { ok: true }; }

/* 来店翌日アンケートの回答(GASが保存する)と、送った人数 */
async function getSurveys(from, to) {
  const s = await timeout(F.getDocs(F.query(F.collection(db, 'surveys'), F.where('at', '>=', F.Timestamp.fromMillis(from)), F.where('at', '<', F.Timestamp.fromMillis(to)))), 30000);
  return s.docs.map(d => { const x = d.data(); return { ...x, id: d.id, at: x.at ? ms(x.at) : 0, visitAt: x.visitAt ? ms(x.visitAt) : 0 }; });
}
async function getSurveySent(from, to, field = 'surveySentAt') {
  const s = await timeout(F.getDocs(F.query(CUSTOMERS, F.where(field, '>=', F.Timestamp.fromMillis(from)), F.where(field, '<', F.Timestamp.fromMillis(to)))), 30000);
  return s.docs.map(d => ({ uid: d.id, sentAt: ms(d.data()[field]) }));
}
/* クーポン(常連アンケートのお礼)。GASが発行し、会計画面で使用済みにする */
const couponOf = d => { const x = d.data(); return { code: d.id, ...x, issuedAt: x.issuedAt ? ms(x.issuedAt) : 0, expiresAt: x.expiresAt ? ms(x.expiresAt) : 0, usedAt: x.usedAt ? ms(x.usedAt) : 0 }; };
async function getCoupon(code) {
  const d = await timeout(F.getDoc(F.doc(db, 'coupons', String(code).toUpperCase())));
  return d.exists() ? couponOf(d) : null;
}
async function useCoupon(code, undo) {
  await timeout(F.updateDoc(F.doc(db, 'coupons', code), { usedAt: undo ? null : F.serverTimestamp() }));
  return { ok: true };
}
async function recentCoupons(days = 120) {   // 最近発行したクーポン(新しい順)
  const s = await timeout(F.getDocs(F.query(F.collection(db, 'coupons'), F.where('issuedAt', '>=', F.Timestamp.fromMillis(Date.now() - days * 864e5)))), 20000);
  return s.docs.map(couponOf).sort((a, b) => b.issuedAt - a.issuedAt);
}
async function getPayments(from, to) {
  const s = await timeout(F.getDocs(F.query(PAYMENTS, F.where('at', '>=', F.Timestamp.fromMillis(from)), F.where('at', '<', F.Timestamp.fromMillis(to)))), 30000);
  return s.docs.map(d => { const x = d.data(); return { ...x, at: x.at ? ms(x.at) : 0 }; });
}

/* ---------- 商品分析 ---------- */
/* 指定期間(ミリ秒)の注文明細を取得する。呼び出しは除く */
async function getLines(from, to) {
  const s = await timeout(F.getDocs(F.query(LINES,
    F.where('at', '>=', F.Timestamp.fromMillis(from)), F.where('at', '<', F.Timestamp.fromMillis(to)))), 30000);
  return s.docs.map(toLine).filter(l => !l.call);
}

/* 接続状態(通信が切れているとき画面に出す) */
function watchOnline(cb) {
  const f = () => cb(navigator.onLine);
  addEventListener('online', f); addEventListener('offline', f); f();
}

export { VER, nomiOK, allowReentry, moveTable, getVisitAns, saveVisitAns, getVisitAnswers, setNomiUntil, getCoupon, useCoupon, recentCoupons, watchColl, putDoc, removeDoc, getSurveys, getSurveySent, getCloses, saveClose, getCumResets, addCumReset, deleteCumReset, recordPayment, deletePayment, getPayments, clearOldSold, setMode, inMode, anon, watchStaff, login, logout, resetPass, idToken, staffEmail, watchMenu, getMenu, saveMenu,
  watchTable, watchTables, addTable, deleteTable, renameTable, openTable, closeTable, newSession, watchKitchen, watchHall, setCooked,
  staffOrder, getSettings, saveSettings, setSold,
  signInLine, myUid, isLineUser, getCustomer, createCustomer, updateProfile, recordOrder, watchCustomers, customerLines,
  placeOrder, callStaff, bill, watchPending, setServed, watchUnpaid, setPaid, getLines, watchOnline, err };
