/* シフトアプリ(harubarushifty)から、確定シフトの出勤者と労働時間を読むためのファイル。
 * レジ締め(close.html)の人件費に使います。
 * 接続先は config.js の SHIFT_API_URL(シフトアプリのスタッフ用GAS。シフト確認画面と同じもの)。
 * 使う機能:getStaffList(スタッフ一覧)・getDayData(その日の確定シフト)。どちらも読むだけで、シフトアプリには書き込みません。 */
(function () {
  const API = (window.MO_CONFIG || {}).SHIFT_API_URL || '';
  const state = { date:'', staffDirectory:[], assigned:[], avgWage:null };
  const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const r2 = h => Math.round((Number(h) || 0) * 100) / 100;
  async function api(action, payload) {
    const res = await fetch(API, { method:'POST', headers:{ 'Content-Type':'text/plain;charset=utf-8' }, body:JSON.stringify({ action, payload:payload || {} }) });
    const json = await res.json();
    if (!json || !json.ok) throw new Error((json && json.error) || 'shift api error');
    return json.data;
  }
  async function load(date) {
    if (!API) throw new Error('SHIFT_API_URL が未設定です');
    const [staff, day] = await Promise.all([api('getStaffList'), api('getDayData', { date })]);
    const byId = new Map((staff || []).map(s => [String(s.id), s.name]));
    state.date = date;
    state.staffDirectory = (staff || []).map(s => s.name).filter(Boolean);
    state.assigned = ((day && day.assigned) || []).map(a => ({ ...a, name:byId.get(String(a.staffId)) || a.staffName || a.name || '' })).filter(a => a.name && a.start && a.end);
    return state;
  }
  /* 指定した時間帯(分。0時からの通し。翌日にまたぐ場合は1440以上)に入っている人と時間(休憩を除く) */
  function periodHoursBreakdown(fromMin, toMinV) {
    const byName = {};
    state.assigned.forEach(a => {
      let s = toMin(a.start), e = toMin(a.end); if (e <= s) e += 1440;
      let m = Math.max(0, Math.min(e, toMinV) - Math.max(s, fromMin));
      if (a.breakStart && a.breakEnd) {
        let bs = toMin(a.breakStart), be = toMin(a.breakEnd); if (be <= bs) be += 1440;
        m -= Math.max(0, Math.min(be, toMinV, e) - Math.max(bs, fromMin, s));
      }
      if (m > 0) byName[a.name] = (byName[a.name] || 0) + m / 60;
    });
    return Object.entries(byName).map(([name, h]) => ({ name, hours:r2(h) })).sort((x, y) => y.hours - x.hours);
  }
  window.ShiftCore = { state, load, periodHoursBreakdown };
})();
