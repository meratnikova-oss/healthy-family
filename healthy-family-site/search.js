// Поиск по анализам и обследованиям: «фгс», «биохимия», «ттг», «оак» — сразу видно, когда сдавали и сколько было.
// Ищем по названиям показателей (с синонимами), группам анализов, названиям записей, типам, заключениям, диагнозам и направлениям.
const SEARCH_ALIASES = {
  'фгс': ['фгдс', 'эгдс', 'гастроскоп', 'эзофагогастродуоденоскоп', 'фиброгастро'],
  'фгдс': ['фгс', 'эгдс', 'гастроскоп', 'эзофагогастродуоденоскоп'],
  'эгдс': ['фгдс', 'фгс', 'гастроскоп'],
  'колоноскопия': ['фкс', 'колоноскоп'], 'фкс': ['колоноскоп'],
  'оак': ['общий анализ крови', 'клинический анализ крови', 'общий (клинический) анализ крови'],
  'кровь': ['анализ крови'],
  'оам': ['общий анализ мочи', 'клинический анализ мочи'],
  'биохимия': ['биохими'], 'биохимический': ['биохими'],
  'гормоны': ['гормон', 'щитовидная железа', 'половые гормоны'],
  'щитовидка': ['щитовидн', 'ттг', 'т4', 'т3'],
  'ттг': ['тиреотропный'], 'сахар': ['глюкоз', 'гликированный'],
  'холестерин': ['липидный', 'холестерин'], 'липиды': ['липидный'],
  'железо': ['обмен железа', 'ферритин'], 'витамины': ['витамин'],
  'узи': ['ультразвук', 'узи'], 'мрт': ['магнитно-резонанс', 'мрт'], 'кт': ['компьютерная томограф', ' кт'],
  'экг': ['электрокардиограм', 'экг'], 'холтер': ['холтер', 'суточное мониторирование'],
  'рентген': ['рентген', 'флюорограф'], 'флюшка': ['флюорограф'], 'флг': ['флюорограф'],
  'мазок': ['мазок', 'цитолог', 'пап-тест'], 'пцр': ['пцр'], 'осипов': ['осипов', 'микробн', 'хромато-масс'],
  'коагулограмма': ['коагулограм', 'мно', 'протромбин', 'фибриноген', 'ачтв'], 'свертываемость': ['коагулограм']
};

function searchTerms(q) {
  const base = q.toLowerCase().replace(/ё/g, 'е').trim();
  const terms = new Set([base]);
  for (const w of [base, ...base.split(/\s+/)]) for (const a of SEARCH_ALIASES[w] || []) terms.add(a);
  return [...terms].filter(t => t.length >= 2);
}
const hit = (text, terms) => { const s = String(text || '').toLowerCase().replace(/ё/g, 'е'); return terms.some(t => s.includes(t)); };

async function runSearch(q, profileIds) {
  const terms = searchTerms(q);
  if (!terms.length) return { metrics: [], records: [] };
  const pset = new Set(profileIds);
  const records = (await db.records.toArray()).filter(r => pset.has(r.profileId));
  const recById = new Map(records.map(r => [r.id, r]));
  const results = (await db.results.toArray()).filter(r => pset.has(r.profileId));
  const sections = Object.fromEntries((await db.sections.toArray()).map(s => [s.id, s]));
  // показатели: совпадение по названию, синониму или группе анализов (биохимия, ОАК…)
  const byMetric = new Map();
  for (const r of results) {
    const m = Metrics.byId(r.metricId);
    const name = Metrics.nameFor(r.metricId, r.rawName);
    const rec = recById.get(r.recordId);
    if (!hit([name, r.rawName, m && m.group, ...(m?.synonyms || []), rec && rec.title].join(' '), terms)) continue;
    const key = r.profileId + '|' + r.metricId;
    if (!byMetric.has(key)) byMetric.set(key, { metricId: r.metricId, profileId: r.profileId, name, group: m && m.group, items: [] });
    byMetric.get(key).items.push(r);
  }
  const metrics = [...byMetric.values()].map(g => { g.items.sort((a, b) => (b.date || '').localeCompare(a.date || '')); return g; })
    .sort((a, b) => (b.items[0].date || '').localeCompare(a.items[0].date || ''));
  // записи: обследования без чисел (ФГС, УЗИ, МРТ) и любые записи, где запрос в названии, заключении, диагнозе, направлениях
  const recHits = records.filter(r => hit([r.title, RECORD_TYPES[r.type], r.conclusion, r.visit?.diagnosis, ...(r.visit?.referrals || []), ...(r.sectionIds || []).map(i => sections[i]?.name)].join(' '), terms)
    || hit(r.text, terms.filter(t => t.length >= 3)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  // направления на обследование, которые ещё не выполнены, — подсветим отдельно
  return { metrics, records: recHits, sections, terms };
}

async function viewSearch() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const q = qs.get('q') || '';
  const family = qs.get('all') === '1';
  const p = await currentProfile();
  if (!p) { location.hash = '#/'; return; }
  const profiles = await spaceProfiles();
  const names = Object.fromEntries(profiles.map(x => [x.id, x.name]));
  app.innerHTML = `<div class="top">${backLink('#/')}<h1 class="grow">Поиск</h1></div>
    <div class="pad stack">
      <input class="in" id="sq" type="search" value="${esc(q)}" placeholder="ФГС, биохимия, ТТГ, гемоглобин, УЗИ…" autocomplete="off" enterkeyhint="search">
      ${profiles.length > 1 ? `<div class="seg"><button type="button" data-sfam="0" class="${family ? '' : 'on'}">${esc(p.name)}</button><button type="button" data-sfam="1" class="${family ? 'on' : ''}">Вся семья</button></div>` : ''}
      <div id="sres" class="stack"></div>
    </div>${nav('home')}`;
  const input = $('#sq');
  const go = () => { const v = input.value.trim(); history.replaceState(null, '', '#/search?q=' + encodeURIComponent(v) + (family ? '&all=1' : '')); draw(v); };
  input.oninput = () => { clearTimeout(go._t); go._t = setTimeout(go, 200); };
  $$('[data-sfam]').forEach(b => b.onclick = () => { location.hash = '#/search?q=' + encodeURIComponent(input.value.trim()) + (b.dataset.sfam === '1' ? '&all=1' : ''); });
  if (!q) setTimeout(() => input.focus(), 50);

  async function draw(v) {
    const box = $('#sres');
    if (!v) { box.innerHTML = `<p class="sub">Например: <b>фгс</b>, <b>биохимия</b>, <b>оак</b>, <b>ттг</b>, <b>ферритин</b>, <b>узи</b>. Ищу по показателям, названиям обследований, заключениям и направлениям.</p>`; return; }
    const res = await runSearch(v, family ? profiles.map(x => x.id) : [p.id]);
    const who = id => family ? ` · ${esc(names[id] || '')}` : '';
    const metricCard = g => {
      const last = g.items[0];
      const val = r => esc(r.num !== null && r.num !== undefined ? fmtNum(r.num) : r.value);
      return `<a class="card srch" href="#/metric/${encodeURIComponent(g.metricId)}" data-sp="${g.profileId}" style="text-decoration:none;color:inherit">
        <div class="between"><b>${esc(g.name)}</b><span class="val ${last.status}">${val(last)} <span class="sub">${esc(last.unit || '')}</span></span></div>
        <span class="sub">Последний раз ${fmtDate(last.date)}${who(g.profileId)} · всего ${g.items.length} ${plural(g.items.length, 'раз', 'раза', 'раз')}${g.group ? ' · ' + esc(g.group) : ''}</span>
        ${g.items.length > 1 ? `<div class="srch-hist">${g.items.slice(0, 8).map(r => `<span class="${r.status === 'low' || r.status === 'high' ? 'flag' : ''}"><i>${fmtDate(r.date)}</i>${val(r)}</span>`).join('')}${g.items.length > 8 ? `<span><i>ещё</i>${g.items.length - 8}</span>` : ''}</div>` : ''}
      </a>`;
    };
    const recRow = r => `<a class="dl-row" href="#/record/${r.id}"><span class="grow" style="min-width:0"><span class="dl-title">${esc(r.title || RECORD_TYPES[r.type] || 'Документ')}</span>
      <span class="sub">${fmtDate(r.date)} · ${esc(RECORD_TYPES[r.type] || 'Документ')}${who(r.profileId)}</span>
      ${r.conclusion ? `<span class="sub" style="display:block;margin-top:2px">${esc(r.conclusion.slice(0, 140))}${r.conclusion.length > 140 ? '…' : ''}</span>` : ''}</span></a>`;
    // «биохимия»: сводка по группе — сколько раз и когда сдавали
    const dates = [...new Set([...res.metrics.flatMap(g => g.items.map(r => r.date)), ...res.records.map(r => r.date)].filter(Boolean))].sort().reverse();
    box.innerHTML = (res.metrics.length || res.records.length) ? `
      ${dates.length ? `<section class="card" style="background:var(--accent-soft)"><b>Сдавали ${dates.length} ${plural(dates.length, 'раз', 'раза', 'раз')}</b>
        <span class="sub" style="color:var(--ink)">Последний — ${fmtDate(dates[0])}${dates.length > 1 ? `. Ранее: ${dates.slice(1, 6).map(fmtDate).join(', ')}${dates.length > 6 ? '…' : ''}` : ''}</span></section>` : ''}
      ${res.records.length ? `<h2 class="faq-h">Обследования и документы · ${res.records.length}</h2><div class="card" style="padding:4px 14px;gap:0">${res.records.slice(0, 30).map(recRow).join('')}</div>` : ''}
      ${res.metrics.length ? `<h2 class="faq-h">Показатели · ${res.metrics.length}</h2>${res.metrics.slice(0, 40).map(metricCard).join('')}` : ''}`
      : `<div class="card"><p class="empty" style="margin:0">По «${esc(v)}» ничего не нашлось. Если анализ сдавали, но его нет в архиве, — загрузите бланк, и он будет находиться.</p></div>`;
    $$('[data-sp]').forEach(a => a.addEventListener('click', () => { settings.profileId = +a.dataset.sp; }));
  }
  draw(q);
}
