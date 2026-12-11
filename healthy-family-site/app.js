const APP_VERSION = '0.16.2';
const app = document.getElementById('app');

// ---------- утилиты ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const fmtDate = d => { if (!d) return 'без даты'; const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]} ${y}`; };
const fmtNum = n => n === null || n === undefined ? '' : String(n).replace('.', ',');
const MEDCARD_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 8v6M9 11h6M8 17h8"/></svg>';
const RECORD_TYPES = { analysis: 'Анализ', ultrasound: 'УЗИ', imaging: 'Снимок / МРТ / КТ', visit: 'Приём врача', procedure: 'Процедура', document: 'Документ' };
const STATUS_TEXT = { low: '↓ Ниже референса', high: '↑ Выше референса', normal: 'В норме' };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2800);
}

const settings = {
  get apiUrl() { return localStorage.getItem('apiUrl') || (typeof HF_CONFIG !== 'undefined' && HF_CONFIG.apiUrl) || ''; },
  get apiToken() { return localStorage.getItem('apiToken') || ''; },
  get profileId() { return +localStorage.getItem('profileId') || null; },
  set profileId(v) { localStorage.setItem('profileId', v); },
  get space() { return localStorage.getItem('space') === 'pets' ? 'pets' : 'people'; },
  set space(v) { localStorage.setItem('space', v); }
};

async function api(action, payload) {
  if (!settings.apiUrl) throw new Error('Не указан адрес сервера. Откройте «Ещё» → «Healthy Family Плюс».');
  let r;
  try { r = await fetch(settings.apiUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, // простой запрос: браузер не делает предварительную проверку
    body: JSON.stringify({ action, ...payload, code: settings.apiToken })
  }); } catch (e) {
    throw new Error('Нет связи с сервером. Если включён VPN — выключите его: с VPN телефон часто не достаёт до серверов в России. Если не помогло, проверьте интернет.');
  }
  const data = await r.json().catch(() => ({}));
  const fail = msg => Object.assign(new Error(msg), { status: r.status, until: data.until });
  if (r.status === 401) throw fail('Ключ не принят. Проверьте его: «Ещё» → «Healthy Family Плюс».');
  if (r.status === 402) throw fail(data.error || 'Срок ключа Плюс закончился. Продлите его: «Ещё» → «Healthy Family Плюс».');
  if (r.status === 429) throw fail(data.error || 'Лимит распознаваний на этот месяц исчерпан.');
  if (r.status === 403) throw fail(data.error || 'Облако ответило 403: проверьте, что у функции включено «Public function».');
  if (!r.ok) throw fail(data.error || 'Сервер распознавания ответил ошибкой ' + r.status);
  return data;
}

// Два пространства: «Семья» (люди) и «Питомцы». Питомцы не смешиваются с людьми.
const spaceOf = p => (p && p.kind === 'pet' ? 'pets' : 'people');
const isFemale = p => p && p.kind !== 'pet' && p.sex === 'f';
async function spaceProfiles(space = settings.space) {
  return (await db.profiles.toArray()).filter(p => spaceOf(p) === space);
}
async function currentProfile() {
  const all = await spaceProfiles();
  if (!all.length) return null;
  return all.find(p => p.id === settings.profileId) || all[0];
}
function spaceSwitch(counts) {
  const sp = settings.space;
  return `<div class="pad" style="margin-top:4px"><div class="seg" role="tablist">
    <button type="button" class="${sp === 'people' ? 'on' : ''}" data-space="people">Семья${counts.people ? ' · ' + counts.people : ''}</button>
    <button type="button" class="${sp === 'pets' ? 'on' : ''}" data-space="pets">Питомцы${counts.pets ? ' · ' + counts.pets : ''}</button></div></div>`;
}
async function spaceCounts() {
  const all = await db.profiles.toArray();
  return { people: all.filter(p => spaceOf(p) === 'people').length, pets: all.filter(p => spaceOf(p) === 'pets').length };
}
function bindSpaceSwitch() {
  $$('[data-space]').forEach(b => b.onclick = () => { settings.space = b.dataset.space; render(); });
}
function emptySpace() {
  const pets = settings.space === 'pets';
  return `<div class="pad stack"><section class="card">
    <h2>${pets ? 'Питомцев пока нет' : 'В семье пока никого'}</h2>
    <p class="sub" style="margin:0">${pets ? 'Добавьте собаку, кошку или другого питомца — у него будут свои разделы, прививки, обработки и лекарства.' : 'Добавьте себя или членов семьи.'}</p>
    <a class="btn" href="#/profile/new?space=${settings.space}">${pets ? 'Добавить питомца' : 'Добавить профиль'}</a></section></div>`;
}

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  sections: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  dynamics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 6-8 3 3"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
};
function nav(active) {
  const items = [['#/', 'home', 'Главная'], ['#/sections', 'sections', 'Разделы'], ['#/calendar', 'calendar', 'Календарь'], ['#/dynamics', 'dynamics', 'Динамика'], ['#/settings', 'settings', 'Ещё']];
  return `<nav class="bottom">${items.map(([h, k, t]) => `<a href="${h}" class="${active === k ? 'on' : ''}">${ICONS[k]}${t}</a>`).join('')}</nav>`;
}
function backLink(href) { return `<a class="back" href="${href}" aria-label="Назад">‹</a>`; }

// Кружки семьи — одинаковые на всех экранах: сначала люди, потом питомцы. Выбор питомца сам переключает пространство.
const PAW = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="7" cy="9" r="2"/><circle cx="17" cy="9" r="2"/><circle cx="10" cy="5.5" r="2"/><circle cx="14" cy="5.5" r="2"/><path d="M12 11c-3 0-6 4-6 6.5 0 1.5 1.2 2.5 2.7 2.5 1.2 0 2-.6 3.3-.6s2.1.6 3.3.6c1.5 0 2.7-1 2.7-2.5C18 15 15 11 12 11z"/></svg>';
// Пастельные цвета кружков, как на макете: у каждого члена семьи свой, одинаковый на всех экранах
const AV_TINTS = ['#DDEAE4', '#DEE6F2', '#F3E5D6', '#EFE0EA', '#E5ECDA', '#E6E2F2'];
function profileChips(all, current) {
  const list = [...all.filter(x => x.kind !== 'pet'), ...all.filter(x => x.kind === 'pet')];
  return `<div class="avrow">${list.map((x, i) => `<button type="button" class="avb ${x.id === current.id ? 'on' : ''}" data-profile="${x.id}" data-pet="${x.kind === 'pet' ? 1 : 0}">
      <span class="avc" style="background:${AV_TINTS[i % AV_TINTS.length]}">${x.kind === 'pet' ? PAW : esc((x.name || '?')[0].toUpperCase())}</span><span class="avn">${esc(x.name)}</span></button>`).join('')}
    <a class="avb" href="#/profile/new"><span class="avc add">+</span><span class="avn">Добавить</span></a></div>`;
}
function bindProfileChips() {
  $$('[data-profile]').forEach(b => b.onclick = () => { settings.space = b.dataset.pet === '1' ? 'pets' : 'people'; settings.profileId = +b.dataset.profile; render(); });
}

function rangeBar(r) {
  const lo = r.refLow, hi = r.refHigh, v = r.num;
  if (v === null || (lo === null && hi === null)) return '';
  let pos;
  if (lo !== null && hi !== null) pos = 25 + ((v - lo) / ((hi - lo) || 1)) * 50;
  else if (hi !== null) pos = 75 * (v / (hi || 1));
  else pos = v < lo ? 15 : 50;
  pos = Math.max(3, Math.min(97, pos));
  const color = r.status === 'low' ? 'var(--low)' : r.status === 'high' ? 'var(--high)' : 'var(--ok)';
  const ref = lo !== null && hi !== null ? `${fmtNum(lo)}–${fmtNum(hi)}` : hi !== null ? `до ${fmtNum(hi)}` : `от ${fmtNum(lo)}`;
  return `<div class="row" style="gap:10px"><div class="bar"><div class="band"></div><div class="dot" style="left:${pos}%;background:${color};box-shadow:0 0 0 1px ${color}"></div></div><span class="ref">${ref}</span></div>`;
}
function resultRow(r, href) {
  const name = Metrics.nameFor(r.metricId, r.rawName);
  return `<a class="metric" href="${href}">
    <div class="between"><span style="flex:1;font-weight:500">${esc(name)}</span>
      <span class="val ${r.status}">${esc(r.num !== null ? fmtNum(r.num) : r.value)}</span>
      <span class="sub">${esc(r.unit)}</span></div>
    ${rangeBar(r)}
    ${r.status === 'low' || r.status === 'high' ? `<span class="tag ${r.status}" style="align-self:flex-start">${STATUS_TEXT[r.status]}</span>` : ''}
    ${!r.refLow && !r.refHigh && r.refText ? `<span class="sub">Норма: ${esc(r.refText)}</span>` : ''}
  </a>`;
}

// ---------- экраны ----------
async function viewOnboarding() {
  app.innerHTML = `
    <div class="top"><h1>Healthy Family</h1></div>
    <div class="pad stack">
      <p class="sub" style="font-size:15px">Архив анализов и медицинских документов для вас и семьи. Всё хранится на этом телефоне.</p>
      <a class="btn ghost" href="#/backup/restore">У меня уже есть данные — восстановить из облака</a>
      ${Install.card()}
      ${profileForm('Создать профиль')}
    </div>`;
  bindProfileForm('people'); Install.bind();
}

const SPECIES = ['Собака', 'Кошка', 'Другое'];
function profileForm(cta, space = 'people', p = {}) {
  if (space === 'pets') return `<form id="pform" class="card">
    <h2>${p.id ? 'Данные питомца' : 'Новый питомец'}</h2>
    <label class="f">Кличка<input class="in" name="name" required value="${esc(p.name || '')}" placeholder="Например, Граф"></label>
    <label class="f">Вид<select class="in" name="species">${SPECIES.map(s => `<option ${p.species === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="f">Порода<input class="in" name="breed" value="${esc(p.breed || '')}" placeholder="Например, лабрадор"></label>
    <label class="f">Пол<select class="in" name="sex"><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Мальчик</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Девочка</option></select></label>
    <label class="f">Дата рождения<input class="in" type="date" name="birth" value="${esc(p.birth || '')}"></label>
    <label class="f">Контакт владельца для экстренной карты<input class="in" name="contact" value="${esc(p.contact || '')}" placeholder="Имя и телефон"></label>
    <button class="btn" type="submit">${cta}</button>
  </form>`;
  return `<form id="pform" class="card">
    <h2>${p.id ? 'Данные профиля' : 'Новый профиль'}</h2>
    <label class="f">Имя<input class="in" name="name" required value="${esc(p.name || '')}" placeholder="Например, Мария"></label>
    <label class="f">Кто это<select class="in" name="kind"><option value="adult" ${p.kind !== 'child' ? 'selected' : ''}>Взрослый</option><option value="child" ${p.kind === 'child' ? 'selected' : ''}>Ребёнок</option></select></label>
    <label class="f">Пол<select class="in" name="sex"><option value="f" ${p.sex !== 'm' ? 'selected' : ''}>Женский</option><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Мужской</option></select></label>
    <label class="f">Дата рождения<input class="in" type="date" name="birth" value="${esc(p.birth || '')}"></label>
    <label class="f">Экстренный контакт<input class="in" name="contact" value="${esc(p.contact || '')}" placeholder="Например, Муж, +7 900 000-00-00"></label>
    <button class="btn" type="submit">${cta}</button>
  </form>`;
}
function bindProfileForm(space = 'people', existing = null) {
  const f = $('#pform');
  f.onsubmit = async e => {
    e.preventDefault();
    const v = n => (f[n] ? f[n].value.trim() : '');
    const data = space === 'pets'
      ? { name: v('name'), kind: 'pet', species: v('species'), breed: v('breed') || null, sex: v('sex'), birth: v('birth') || null, contact: v('contact') || null }
      : { name: v('name'), kind: v('kind'), sex: v('sex'), birth: v('birth') || null, contact: v('contact') || null };
    if (existing) {
      await db.profiles.update(existing.id, data);
      toast('Сохранено');
      location.hash = '#/profile/' + existing.id;
      return;
    }
    const id = await createProfile(data);
    settings.space = space; settings.profileId = id;
    if (typeof seedVaccines === 'function') await seedVaccines(id).catch(() => {});
    location.hash = '#/';
    render();
  };
}

async function viewProfileNew() {
  const space = new URLSearchParams(location.hash.split('?')[1] || '').get('space') === 'pets' ? 'pets' : 'people';
  app.innerHTML = `<div class="top">${backLink('#/')}<h1 class="grow">${space === 'pets' ? 'Новый питомец' : 'Новый профиль'}</h1></div><div class="pad">${profileForm('Добавить', space)}</div>${nav('')}`;
  bindProfileForm(space);
}
async function viewProfileEdit(id) {
  const p = await db.profiles.get(+id);
  if (!p) { location.hash = '#/'; return; }
  const space = spaceOf(p);
  app.innerHTML = `<div class="top">${backLink('#/profile/' + p.id)}<h1 class="grow">Изменить</h1></div>
    <div class="pad stack">${profileForm('Сохранить', space, p)}
    <button type="button" class="btn danger" id="pdel">Удалить ${space === 'pets' ? 'питомца' : 'профиль'} со всеми данными</button></div>${nav('')}`;
  bindProfileForm(space, p);
  $('#pdel').onclick = async () => {
    if (!confirm(`Удалить «${p.name}» вместе со всеми записями, файлами, документами и прививками? Это нельзя отменить.`)) return;
    await deleteProfile(p.id);
    toast('Удалено'); location.hash = '#/';
  };
}

async function latestFlags(profileId) {
  const res = await db.results.where('profileId').equals(profileId).toArray();
  const latest = new Map();
  for (const r of res) {
    const prev = latest.get(r.metricId);
    if (!prev || (r.date || '') > (prev.date || '')) latest.set(r.metricId, r);
  }
  return [...latest.values()].filter(r => r.status === 'low' || r.status === 'high');
}

const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';

// «Требуют внимания»: сворачивается; сверху — текущий год, старые отклонения — отдельно, тоже свёрнуты
function flagsCard(flags) {
  if (!flags.length) return '';
  const y = todayISO().slice(0, 4);
  const now = flags.filter(r => (r.date || '').startsWith(y)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const old = flags.filter(r => !(r.date || '').startsWith(y)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const row = r => `<a class="row ${r.status}" href="#/metric/${encodeURIComponent(r.metricId)}" style="text-decoration:none;color:inherit">
      <span class="badge">${r.status === 'low' ? '↓' : '↑'}</span>
      <div class="grow"><div style="font-weight:500">${esc(Metrics.nameFor(r.metricId, r.rawName))}</div>
        <div class="sub">${r.status === 'low' ? 'Ниже' : 'Выше'} референса · ${fmtDate(r.date)}</div></div>
      <span class="val">${esc(fmtNum(r.num))} <span class="sub">${esc(r.unit)}</span></span></a>`;
  const years = [...new Set(old.map(r => (r.date || '').slice(0, 4) || 'Без даты'))];
  const open = localStorage.getItem('flagsOpen') === '1';
  return `<details class="card fold" id="flagscard" ${open ? 'open' : ''}>
    <summary><h2>Требуют внимания</h2><span class="tag high">${now.length ? now.length + ' в ' + y : 'в ' + y + ' нет'}</span></summary>
    ${now.map(row).join('') || `<p class="empty" style="margin:0">В ${y} году всё в норме или анализов ещё не было.</p>`}
    ${old.length ? `<details class="fold-inner"><summary><span>Предыдущие годы</span><span class="sub">${old.length}</span></summary>
      ${years.map(yy => `<div class="dl-month">${yy}</div>${old.filter(r => ((r.date || '').slice(0, 4) || 'Без даты') === yy).map(row).join('')}`).join('')}
      <span class="sub">Это последние значения, которые с тех пор не пересдавались. Если показатель уже в норме — загрузите свежий анализ.</span></details>` : ''}
  </details>`;
}

// ---------- главная ----------
// Порядок как в бумажной медкарте: чья карта → папки с документами → сегодня → динамика.
// Всё, что «требует внимания», собрано за колокольчиком, а не наверху главной.
const HOME_IC = {
  analysis: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v14a3 3 0 0 0 6 0V3M5 3h10M14.5 3h4.5M16 3v12a2.5 2.5 0 0 0 5 0V3"/><path d="M7 11h6"/></svg>',
  scans: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3.2"/></svg>',
  visits: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v6a4 4 0 0 0 8 0V3"/><path d="M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/></svg>',
  meds: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="M9.5 9.5l5 5"/></svg>',
  docs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 11h18"/></svg>',
  sections: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  vaccines: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l4 4M19 5l-9.5 9.5M14 6l4 4M7 13l4 4M8.5 15.5L4 20M12 7l5 5-6.5 6.5-5-5z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  paw: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="7" cy="9" r="2"/><circle cx="17" cy="9" r="2"/><circle cx="10" cy="5.5" r="2"/><circle cx="14" cy="5.5" r="2"/><path d="M12 11c-3 0-6 4-6 6.5 0 1.5 1.2 2.5 2.7 2.5 1.2 0 2-.6 3.3-.6s2.1.6 3.3.6c1.5 0 2.7-1 2.7-2.5C18 15 15 11 12 11z"/></svg>'
};
const LEAF = '<svg viewBox="0 0 512 512" width="26" height="26" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#0E6B66"/><g transform="translate(256 256) scale(1.18) translate(-272 -252)"><path d="M256 400 C256 340 258 300 270 262" stroke="#F5F3EE" stroke-width="18" stroke-linecap="round" fill="none"/><path d="M270 262 C268 180 320 120 404 104 C410 190 360 254 270 262 Z" fill="#F5F3EE"/><path d="M258 312 C252 252 206 214 140 214 C140 274 186 318 258 312 Z" fill="#9CC7BE"/></g></svg>';

// Все «требует внимания» в одном месте: колокольчик на главной и экран уведомлений
async function attentionItems(p) {
  const items = [];
  const flags = p ? await latestFlags(p.id) : [];
  const y = todayISO().slice(0, 4);
  const now = flags.filter(r => (r.date || '').startsWith(y));
  if (flags.length) items.push({ key: 'flags', n: now.length, html: flagsCard(flags) });
  const docs = await expiringDocs();
  if (docs.length) {
    const names = Object.fromEntries((await db.profiles.toArray()).map(x => [x.id, x.name]));
    items.push({ key: 'docs', n: docs.length, html: '<section class="card" style="background:var(--high-soft)"><h2>Заканчивается срок документов</h2>' + docs.map(d => `<a class="row hist" href="#/doc/${d.id}"><span class="grow">${esc(docTitle(d))} · ${esc(names[d.profileId] || '')}</span>${expiryTag(d)}</a>`).join('') + '</section>' });
  }
  const m = await Backup.meta();
  if (m.enabled && m.error) items.push({ key: 'backup', n: 1, html: `<a class="card" href="#/settings" style="text-decoration:none;color:inherit;background:var(--high-soft)"><h2>Резервная копия не сохранилась</h2><span class="sub">${esc(m.error)} · открыть настройки</span></a>` });
  else if (!m.enabled && (await db.records.count()) >= 3 && localStorage.getItem('bkNag') !== new Date().toISOString().slice(0, 7))
    items.push({ key: 'backup', n: 1, html: `<section class="card" style="background:var(--high-soft)"><h2>Данные есть только в этом телефоне</h2><span class="sub">Включите зашифрованную копию в облаке или скачайте архив файлом, чтобы ничего не потерять.</span>
      <div class="row"><a class="btn" href="#/settings" style="flex:1">Включить</a><button type="button" class="btn ghost" id="bknag" style="flex:1">Позже</button></div></section>` });
  if (Plan.isOwner()) {
    const n = await MailInbox.count();
    if (n) items.push({ key: 'mail', n, html: `<a class="card" href="#/inbox" style="text-decoration:none;color:inherit;background:var(--accent-soft)"><div class="between"><h2>Из почты: ${n} ${plural(n, 'новое письмо', 'новых письма', 'новых писем')}</h2><span style="color:var(--accent);font-weight:600">Разобрать ›</span></div></a>` });
  }
  return items;
}

async function homeChart(p) {
  const res = (await db.results.where('profileId').equals(p.id).toArray()).filter(r => r.num !== null);
  const by = new Map(); res.forEach(r => (by.get(r.metricId) || by.set(r.metricId, []).get(r.metricId)).push(r));
  const top = [...by.entries()].filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length || (b[1].map(r => r.date).sort().pop() || '').localeCompare(a[1].map(r => r.date).sort().pop() || '')).slice(0, 4);
  if (!top.length) return `<section class="card"><div class="between"><h2>Динамика показателей</h2><a href="#/dynamics" class="more">Все</a></div>
    <p class="empty" style="margin:0">График появится, когда один и тот же показатель будет сдан хотя бы два раза.</p></section>`;
  const want = localStorage.getItem('homeMetric:' + p.id);
  const [id, list] = top.find(([k]) => k === want) || top[0];
  list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const last = list[list.length - 1];
  return `<section class="card" id="homechart"><div class="between"><h2>Динамика показателей</h2><a href="#/dynamics" class="more">Все</a></div>
    ${top.length > 1 ? `<div class="mchips">${top.map(([k, l]) => `<button type="button" class="pill ${k === id ? 'on' : ''}" data-hm="${esc(k)}">${esc(Metrics.nameFor(k, l[0].rawName))}</button>`).join('')}</div>` : ''}
    <a href="#/metric/${encodeURIComponent(id)}" style="text-decoration:none;color:inherit">
      <div class="sub">${esc(Metrics.nameFor(id, last.rawName))}${last.unit ? ', ' + esc(last.unit) : ''} · последнее ${fmtDate(last.date)}</div>
      ${chart(list.slice(-8))}</a></section>`;
}

async function viewHome() {
  const all = await db.profiles.toArray();
  if (!all.length) return viewOnboarding();
  const p = (await currentProfile()) || all[0];
  if (spaceOf(p) !== settings.space) settings.space = spaceOf(p);
  settings.profileId = p.id;
  const pet = p.kind === 'pet';
  const upcoming = (await homeEvents(await spaceProfiles(), 60)).filter(e => e.kind !== 'cycle').slice(0, 3); // цикл — в своей карточке
  const toBuy = await buyList(p.id);
  const today = await todayMeds(p);
  const cnt = async types => (await db.records.where('profileId').equals(p.id).toArray()).filter(r => types.includes(r.type || 'document')).length;
  const nDocs = await db.idDocs.where('profileId').equals(p.id).count();
  const nMeds = (await db.meds.where('profileId').equals(p.id).toArray()).filter(m => m.active !== false).length;
  const nSec = await db.sections.where('profileId').equals(p.id).count();
  const n = (k, w) => k ? `${k} ${w}` : 'Пусто';
  const tiles = pet ? [
    ['#/kind/analysis', 'analysis', 'Анализы', n(await cnt(['analysis']), 'зап.')],
    ['#/kind/visits', 'visits', 'Осмотры', n(await cnt(['visit', 'procedure']), 'зап.')],
    ['#/vaccines/' + p.id, 'vaccines', 'Прививки', 'и обработки'],
    ['#/meds/' + p.id, 'meds', 'Лекарства', nMeds ? nMeds + ' активн.' : 'Пусто'],
    ['#/docs/' + p.id, 'docs', 'Документы', n(nDocs, 'шт.')],
    ['#/sections', 'sections', 'Все разделы', nSec + ' папок']
  ] : [
    ['#/kind/analysis', 'analysis', 'Анализы', n(await cnt(['analysis']), 'зап.')],
    ['#/kind/scans', 'scans', 'УЗИ, МРТ, КТ', n(await cnt(['ultrasound', 'imaging']), 'зап.')],
    ['#/kind/visits', 'visits', 'Приёмы врачей', n(await cnt(['visit', 'procedure']), 'зап.')],
    ['#/meds/' + p.id, 'meds', 'Лекарства', nMeds ? nMeds + ' активн.' : 'Пусто'],
    ['#/docs/' + p.id, 'docs', 'Документы', nDocs ? nDocs + ' шт.' : 'Полис, СНИЛС'],
    ['#/sections', 'sections', 'По врачам', nSec + ' разделов']
  ];
  const todayRows = [
    ...today.map(t => `<label class="row" style="min-height:44px">
      <input type="checkbox" data-take="${t.med.id}|${t.time}" ${t.taken ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--accent)">
      <span class="grow">${esc(t.med.name)}${t.med.dose ? ' · ' + esc(t.med.dose) : ''}</span><span class="sub">${esc(t.time)}</span></label>`),
    ...upcoming.map(eventRow)
  ];
  app.innerHTML = `
    <div class="top home-top"><div class="grow"><div class="brand">${LEAF}Healthy Family</div></div>
      <a class="bell" href="#/alerts" aria-label="Уведомления">${HOME_IC.bell}<span class="bdg" id="bdg" hidden></span></a></div>
    ${profileChips(all, p)}
    <div class="pad stack">
      <a class="searchbar" href="#/search">${SEARCH_ICON}<span>Найти анализ: ФГС, биохимия, ТТГ…</span></a>
      <h2 class="hh" style="margin-top:4px">Документы и записи</h2>
      <div class="grid3">${tiles.map(([h, ic, t, sub]) => `<a class="htile" href="${h}"><span class="hic">${HOME_IC[ic]}</span><b>${t}</b><span class="sub">${sub}</span></a>`).join('')}</div>
      ${await medcardBlock(p)}
      ${await cycleCard(p)}
      <section class="card">
        <div class="between"><h2>Сегодня и скоро</h2><a href="#/calendar" class="more">Календарь</a></div>
        ${todayRows.join('') || `<p class="empty" style="margin:0">Ничего не запланировано. <a href="#/med/new/${p.id}">Добавить лекарство</a></p>`}
      </section>
      ${buyCard(toBuy, p.id)}
      ${await homeChart(p)}
    </div>
    <a class="fab" href="#/upload">+ Загрузить</a>
    ${nav('home')}`;
  bindProfileChips(); bindCycleCard(p, () => viewHome());
  $$('[data-take]').forEach(c => c.onchange = async () => { const [m, t] = c.dataset.take.split('|'); await toggleTaken(+m, t, c.checked); });
  $$('[data-hm]').forEach(b => b.onclick = () => { localStorage.setItem('homeMetric:' + p.id, b.dataset.hm); viewHome(); });
  bindBuyCard(() => viewHome());
  if (!Install.standalone) { $('.pad.stack').insertAdjacentHTML('afterbegin', Install.card()); Install.bind(); }
  attentionItems(p).then(items => {
    const total = items.reduce((a, i) => a + (i.n || 0), 0), b = $('#bdg');
    if (b && total) { b.textContent = total > 9 ? '9+' : total; b.hidden = false; }
  });
}

const SQ_IC = {
  sos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 7.5v9M7.5 12h9"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>'
};
// Медкарта: одна понятная карточка — что в ней внутри, и два действия к приёму врача
async function medcardBlock(p) {
  const hist = await db.history.where('profileId').equals(p.id).toArray();
  const cnt = k => hist.filter(h => h.kind === k).length;
  const vac = await db.vaccines.where('profileId').equals(p.id).count();
  const facts = p.kind === 'pet'
    ? [vac ? `Прививки и обработки: ${vac}` : 'Прививки и обработки', hist.length ? `Записей в анамнезе: ${hist.length}` : 'Болезни, операции']
    : [p.blood ? `Кровь ${p.blood}${p.rh ? ' ' + p.rh : ''}` : 'Группа крови не указана', `Аллергии: ${cnt('allergy') || 'нет'}`, `Заболевания: ${cnt('diagnosis') || 'нет'}`, `Операции: ${cnt('surgery') || 'нет'}`, `Прививки: ${vac || 'нет'}`];
  return `<section class="card mc">
    <a class="mc-head" href="#/profile/${p.id}"><span class="hic">${MEDCARD_ICON}</span>
      <span class="grow"><b>Медкарта</b><span class="sub">${p.kind === 'pet' ? 'Анамнез, прививки, обработки' : 'Болезни, операции, аллергии, прививки'}</span></span><span class="chev" aria-hidden="true">›</span></a>
    <div class="mc-facts">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>
    <div class="mc-sq">
      <a class="sq warm" href="#/emergency/${p.id}"><span class="sq-ic">${SQ_IC.sos}</span><b>Экстренная карта</b><span class="sub">Показать врачу скорой</span></a>
      <a class="sq" href="#/summary/${p.id}"><span class="sq-ic">${SQ_IC.doc}</span><b>Сводка для врача</b><span class="sub">История к приёму</span></a>
    </div></section>`;
}

// Цикл на главной — только для взрослых женских профилей
async function cycleCard(p) {
  if (!(isFemale(p) && p.kind === 'adult')) return '';
  const st = await cycleStats(p.id);
  const open = st.last && !st.last.end;
  const next = st.predictions[0];
  const len = st.cycleLen, day = st.dayOfCycle && st.dayOfCycle <= len + 10 ? st.dayOfCycle : null;
  const dots = day ? Array.from({ length: len }, (_, i) => {
    const n = i + 1, cls = n <= st.periodLen ? 'p' : n === len - 13 ? 'o' : (n >= len - 18 && n <= len - 12) ? 'f' : '';
    return `<i class="${cls}${n === day ? ' now' : ''}"></i>`;
  }).join('') : '';
  return `<section class="card cyc">
    <div class="between"><h2>Цикл</h2><a href="#/cycle/${p.id}" class="more">Календарь</a></div>
    ${st.last ? `<div class="row" style="gap:16px;align-items:flex-end">
        <div><div class="sub">${open ? 'Идут месячные' : 'День цикла'}</div><div class="cyc-big">${open ? (daysBetween(st.last.start, todayISO()) + 1) + '-й день' : day ? day : '—'}</div></div>
        <div class="grow"><div class="sub">Следующие</div><div style="font-weight:600">${next ? fmtDate(next.start) : '—'}</div><div class="sub">${next ? relDays(next.start) : ''}</div></div></div>
      ${dots ? `<div class="cyc-dots" aria-hidden="true">${dots}</div>` : ''}`
      : '<p class="sub" style="margin:0">Отметьте начало месячных — приложение посчитает день цикла и прогноз.</p>'}
    <button type="button" class="btn ${open ? '' : 'ghost'}" id="cyc-btn">${open ? 'Конец менструации' : 'Начало менструации'}</button>
  </section>`;
}
function bindCycleCard(p, after) {
  const b = $('#cyc-btn'); if (!b) return;
  b.onclick = async () => {
    const st = await cycleStats(p.id);
    if (st.last && !st.last.end) await db.cycles.update(st.last.id, { end: todayISO() });
    else await db.cycles.add({ profileId: p.id, start: todayISO(), end: null });
    toast('Отмечено'); after();
  };
}

// Экран за колокольчиком: отклонения в анализах, сроки документов, резервная копия, почта
async function viewAlerts() {
  const p = await currentProfile();
  const items = await attentionItems(p);
  app.innerHTML = `<div class="top">${backLink('#/')}<div class="grow"><div class="sub">${p ? esc(p.name) : ''}</div><h1>Уведомления</h1></div></div>
    <div class="pad stack">${items.map(i => i.html).join('') || '<section class="card"><p class="empty" style="margin:0">Всё спокойно: отклонений в последних анализах нет, документы в порядке.</p></section>'}
      ${items.some(i => i.key === 'flags') ? '<span class="sub">Здесь последние значения вне нормы из бланков. Это повод обсудить их с врачом, а не диагноз.</span>' : ''}</div>
    ${nav('')}`;
  const fc = $('#flagscard');
  if (fc) { fc.open = true; }
  const nb = $('#bknag'); if (nb) nb.onclick = () => { localStorage.setItem('bkNag', new Date().toISOString().slice(0, 7)); nb.closest('section').remove(); };
}

// Папки с главной: все анализы, все исследования, все приёмы — одной лентой по датам
const KINDS = {
  analysis: ['Анализы', ['analysis']],
  scans: ['УЗИ, МРТ, КТ', ['ultrasound', 'imaging']],
  visits: ['Приёмы врачей', ['visit', 'procedure']]
};
async function viewKind(kind) {
  const k = KINDS[kind]; const p = await currentProfile();
  if (!k || !p) { location.hash = '#/'; return; }
  app.innerHTML = `<div class="top">${backLink('#/')}<div class="grow"><div class="sub">${esc(p.name)}</div><h1>${p.kind === 'pet' && kind === 'visits' ? 'Осмотры' : k[0]}</h1></div></div>
    <div class="pad stack" style="gap:10px" id="kindbox"></div>
    <a class="fab" href="#/upload">+ Загрузить</a>${nav('')}`;
  await datesView(p, $('#kindbox'), k[1]);
}

async function viewSections() {
  const all = await db.profiles.toArray();
  if (!all.length) return viewOnboarding();
  const counts = await spaceCounts();
  const profiles = await spaceProfiles();
  const p = await currentProfile();
  if (!p) { app.innerHTML = `<div class="top"><h1 class="grow">Разделы</h1></div>${spaceSwitch(counts)}${emptySpace()}${nav('sections')}`; bindSpaceSwitch(); return; }
  const byDates = localStorage.getItem('secView') === 'dates';
  const sections = (await db.sections.where('profileId').equals(p.id).toArray()).sort((a, b) => a.order - b.order);
  const counts2 = {}, flagsBy = {};
  const flags = await latestFlags(p.id);
  for (const s of sections) counts2[s.id] = await db.records.where('sectionIds').equals(s.id).count();
  const plans = await db.plans.where('profileId').equals(p.id).toArray();
  const planBy = {}; for (const pl of plans) if (!planBy[pl.sectionId] || (pl.nextDate || '9') < (planBy[pl.sectionId].nextDate || '9')) planBy[pl.sectionId] = pl;
  // «вне нормы» считаем в том разделе, где лежит сам анализ, а не по справочнику показателей
  for (const f of flags) { const rec = f.recordId ? await db.records.get(f.recordId) : null; for (const sid of (rec && rec.sectionIds) || []) if (sections.some(s => s.id === sid)) flagsBy[sid] = (flagsBy[sid] || 0) + 1; }
  app.innerHTML = `
    <div class="top"><h1 class="grow">${byDates ? 'Все записи' : 'Разделы'}</h1>${byDates ? '' : '<a class="pill" href="#/sections/edit" style="text-decoration:none;color:inherit">Изменить</a>'}</div>
    ${profileChips(all, p)}
    <div class="pad" style="padding-bottom:0"><div class="seg" role="tablist"><button type="button" data-sview="sections" class="${byDates ? '' : 'on'}">По разделам</button><button type="button" data-sview="dates" class="${byDates ? 'on' : ''}">По датам</button></div></div>
    ${byDates ? `<div class="pad stack" style="gap:10px" id="datesbox"></div>` : `<div class="pad stack" style="gap:10px">
      <div class="grid2">
      ${sections.map(s => {
        const pl = planBy[s.id];
        const status = flagsBy[s.id] ? `<span class="sub" style="color:var(--high);font-weight:600">${flagsBy[s.id]} вне нормы</span>` : pl && pl.nextDate ? `<span class="sub" style="color:var(--accent);font-weight:600">${esc(pl.name)} ${relDays(pl.nextDate)}</span>` : '';
        return `<a class="tile" href="#/section/${s.id}">
          <div class="row" style="gap:8px"><span class="dotc" style="background:${s.color}"></span><span style="font-weight:600;font-size:14px">${esc(s.name)}</span></div>
          <span class="sub">${counts2[s.id] ? counts2[s.id] + ' ' + plural(counts2[s.id], 'запись', 'записи', 'записей') : 'Пусто'}</span>${status}
        </a>`; }).join('')}
      <button type="button" class="tile" id="addsec" style="border:1.5px dashed #9AA0AA;background:transparent;cursor:pointer;justify-content:center;align-items:center">+ Свой раздел</button>
      </div>
    </div>`}
    ${nav('sections')}`;
  bindProfileChips(); bindSpaceSwitch();
  $$('[data-sview]').forEach(b => b.onclick = () => { localStorage.setItem('secView', b.dataset.sview); viewSections(); });
  if (byDates) { await datesView(p, $('#datesbox')); return; }
  $('#addsec').onclick = async () => {
    const name = prompt('Название раздела');
    if (!name || !name.trim()) return;
    await db.sections.add({ profileId: p.id, name: name.trim(), color: SECTION_COLORS[sections.length % SECTION_COLORS.length], order: sections.length });
    render();
  };
}
function plural(n, a, b, c) { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c; }
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); }
function relDays(date) {
  if (!date) return '';
  const n = daysBetween(todayISO(), date);
  if (n < 0) return 'просрочено';
  if (n === 0) return 'сегодня';
  if (n === 1) return 'завтра';
  if (n < 31) return `через ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  const m = Math.round(n / 30.4);
  if (m < 12) return `через ${m} мес`;
  const y = Math.round(n / 365);
  return `через ${y} ${plural(y, 'год', 'года', 'лет')}`;
}
function addMonths(date, n) { const d = new Date(date + 'T12:00:00'); d.setMonth(d.getMonth() + +n); return d.toISOString().slice(0, 10); }

// Изменение разделов: переименовать, цвет, порядок, удалить
async function viewSectionsEdit() {
  const p = await currentProfile();
  if (!p) { location.hash = '#/sections'; return; }
  const draw = async () => {
    const sections = (await db.sections.where('profileId').equals(p.id).toArray()).sort((a, b) => a.order - b.order);
    app.innerHTML = `<div class="top">${backLink('#/sections')}<div class="grow"><div class="sub">${esc(p.name)}</div><h1>Изменить разделы</h1></div></div>
      <div class="pad stack" style="gap:10px">
        ${sections.map((s, i) => `<section class="card" style="gap:8px;padding:12px">
          <div class="row" style="gap:8px">
            <input class="in" data-name="${s.id}" value="${esc(s.name)}" aria-label="Название раздела" style="flex:1">
            <button type="button" class="pill" data-up="${s.id}" ${i === 0 ? 'disabled' : ''} aria-label="Выше">↑</button>
            <button type="button" class="pill" data-down="${s.id}" ${i === sections.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">${SECTION_COLORS.map(c => `<button type="button" data-color="${s.id}|${c}" aria-label="Цвет" style="width:28px;height:28px;border-radius:14px;border:${c === s.color ? '3px solid var(--ink)' : '1px solid #ddd'};background:${c};cursor:pointer"></button>`).join('')}
            <button type="button" class="linkbtn" data-del="${s.id}" style="margin-left:auto;color:var(--high)">Удалить</button></div>
        </section>`).join('')}
        <p class="sub" style="margin:0">Название сохраняется, когда вы выходите из поля. Записи удалённого раздела не пропадают: они остаются в других своих разделах или переходят в «Прочее».</p>
      </div>${nav('sections')}`;
    $$('[data-name]').forEach(i => i.onchange = async () => { if (i.value.trim()) { await db.sections.update(+i.dataset.name, { name: i.value.trim() }); toast('Переименовано'); } });
    $$('[data-color]').forEach(b => b.onclick = async () => { const [id, c] = b.dataset.color.split('|'); await db.sections.update(+id, { color: c }); draw(); });
    const move = async (id, dir) => {
      const i = sections.findIndex(s => s.id === id), j = i + dir;
      if (j < 0 || j >= sections.length) return;
      await db.sections.update(sections[i].id, { order: j }); await db.sections.update(sections[j].id, { order: i });
      sections.forEach(async (s, k) => { if (k !== i && k !== j && s.order !== k) await db.sections.update(s.id, { order: k }); });
      draw();
    };
    $$('[data-up]').forEach(b => b.onclick = () => move(+b.dataset.up, -1));
    $$('[data-down]').forEach(b => b.onclick = () => move(+b.dataset.down, 1));
    $$('[data-del]').forEach(b => b.onclick = async () => {
      const s = sections.find(x => x.id === +b.dataset.del);
      const n = await db.records.where('sectionIds').equals(s.id).count();
      if (!confirm(`Удалить раздел «${s.name}»?${n ? ` ${n} ${plural(n, 'запись останется', 'записи останутся', 'записей останутся')} в других разделах или в «Прочее».` : ''}`)) return;
      await removeSection(p.id, s.id);
      draw();
    });
  };
  draw();
}
async function removeSection(profileId, sectionId) {
  let other = await db.sections.where('profileId').equals(profileId).filter(x => x.name === 'Прочее' && x.id !== sectionId).first();
  const recs = await db.records.where('sectionIds').equals(sectionId).toArray();
  for (const r of recs) {
    let ids = (r.sectionIds || []).filter(x => x !== sectionId);
    if (!ids.length) {
      if (!other) { const oid = await db.sections.add({ profileId, name: 'Прочее', color: '#6B7280', order: 99 }); other = { id: oid }; }
      ids = [other.id];
    }
    await db.records.update(r.id, { sectionIds: ids });
  }
  await db.plans.where('sectionId').equals(sectionId).delete();
  await db.sections.delete(sectionId);
}

async function viewSection(id, tab = 'timeline') {
  const s = await db.sections.get(+id);
  if (!s) { location.hash = '#/sections'; return; }
  const p = await db.profiles.get(s.profileId);
  const records = (await db.records.where('sectionIds').equals(s.id).toArray()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const clinics = await db.clinics.toArray(), doctors = await db.doctors.toArray();
  const nm = (arr, id) => (arr.find(x => x.id === id) || {}).name || '';
  const plans = (await db.plans.where('sectionId').equals(s.id).toArray()).sort((a, b) => (a.nextDate || '9').localeCompare(b.nextDate || '9'));
  // ведущий врач — тот, кто чаще всего встречается в записях раздела
  const docCount = {}; records.forEach(r => { if (r.doctorId) docCount[r.doctorId] = (docCount[r.doctorId] || 0) + 1; });
  const lead = Object.entries(docCount).sort((a, b) => b[1] - a[1])[0];
  const leadRec = lead && records.find(r => r.doctorId === +lead[0]);
  const tabs = [['timeline', 'Хронология'], ['metrics', 'Показатели'], ['files', 'Документы']];
  app.innerHTML = `
    <div class="top">${backLink('#/sections')}<div class="grow"><div class="sub">${esc(p.name)}</div><div class="row" style="gap:10px"><span class="dotc" style="width:12px;height:12px;border-radius:6px;background:${s.color}"></span><h1>${esc(s.name)}</h1></div></div>
      <button type="button" class="pill" id="rename">Переименовать</button></div>
    <div class="pad stack">
      ${lead ? `<span class="sub" style="margin-top:-6px">Ведущий врач: ${esc(nm(doctors, +lead[0]))}${leadRec && leadRec.clinicId ? ' · ' + esc(nm(clinics, leadRec.clinicId)) : ''}</span>` : ''}
      <section class="card">
        <div class="between"><h2>Плановые обследования</h2><button type="button" class="linkbtn" id="addplan">+ Добавить</button></div>
        ${plans.length ? plans.map(pl => `<div class="row">
            <div class="grow"><div style="font-weight:500">${esc(pl.name)}</div><div class="sub">${pl.everyMonths ? 'Раз в ' + monthsText(pl.everyMonths) : 'Без повтора'}${pl.lastDate ? ' · было ' + fmtDate(pl.lastDate) : ''}</div></div>
            <span class="tag ${pl.nextDate && pl.nextDate < todayISO() ? 'high' : 'kind'}">${pl.nextDate ? relDays(pl.nextDate) : 'без даты'}</span>
            <button type="button" class="pill" data-plan="${pl.id}" aria-label="Изменить">…</button></div>`).join('')
          : '<p class="empty" style="margin:0">Например, «Осмотр раз в год». Интервал задаёте вы или врач — приложение только напомнит.</p>'}
      </section>
      <div class="seg" role="tablist">${tabs.map(([k, t]) => `<button type="button" class="${tab === k ? 'on' : ''}" data-stab="${k}">${t}</button>`).join('')}</div>
      <div id="stab"></div>
      <a class="btn" href="#/upload?section=${s.id}">Добавить запись в раздел</a>
    </div>
    ${nav('sections')}`;
  const box = $('#stab');
  if (tab === 'timeline') {
    let lastY = null;
    box.innerHTML = records.length ? records.map(r => { const y = (r.date || '').slice(0, 4) || 'Без даты'; const head = y !== lastY ? `<div class="dl-month" style="margin:${lastY ? 10 : 0}px 0 4px">${y}</div>` : ''; lastY = y; return head + `
      <div class="tl"><div class="rail"><i style="background:${s.color}"></i><b></b></div>
        <a href="#/record/${r.id}">
          <div class="between"><span class="tag kind">${esc(RECORD_TYPES[r.type] || 'Документ')}</span><span class="sub">${fmtDate(r.date)}</span></div>
          <span style="font-weight:500">${esc(r.title || RECORD_TYPES[r.type])}</span>
          <span class="sub">${esc([nm(doctors, r.doctorId), nm(clinics, r.clinicId)].filter(Boolean).join(' · '))}</span>
        </a></div>`; }).join('') : '<div class="card"><p class="empty">В разделе пока нет записей.</p></div>';
  } else if (tab === 'metrics') {
    const recIds = new Set(records.map(r => r.id));
    const res = (await db.results.where('profileId').equals(p.id).toArray()).filter(r => recIds.has(r.recordId));
    const latest = new Map(); res.forEach(r => { const q = latest.get(r.metricId); if (!q || (r.date || '') > (q.date || '')) latest.set(r.metricId, r); });
    box.innerHTML = latest.size ? `<section class="card"><div>${[...latest.values()].map(r => resultRow(r, '#/metric/' + encodeURIComponent(r.metricId))).join('')}</div></section>`
      : '<div class="card"><p class="empty">В записях раздела нет числовых показателей.</p></div>';
  } else {
    const files = [];
    for (const r of records) for (const f of await db.files.where('recordId').equals(r.id).toArray()) files.push({ f, r });
    const byRec = new Map(); files.forEach(({ f, r }) => { if (!byRec.has(r.id)) byRec.set(r.id, { r, fs: [] }); byRec.get(r.id).fs.push(f); });
    box.innerHTML = byRec.size ? `<section class="card">${[...byRec.values()].map(({ r, fs }, k) => `<div class="stack" style="gap:6px"><a href="#/record/${r.id}" style="color:inherit;text-decoration:none;font-weight:600">${esc(r.title || RECORD_TYPES[r.type] || 'Документ')} <span class="sub" style="font-weight:400">· ${fmtDate(r.date)}</span></a>${originalThumbs(fs, k === 0)}</div>`).join('<div style="height:1px;background:var(--soft)"></div>')}</section>`
      : '<div class="card"><p class="empty">Файлов пока нет.</p></div>';
    bindOriginals();
  }
  $$('[data-stab]').forEach(b => b.onclick = () => viewSection(id, b.dataset.stab));
  $('#rename').onclick = async () => { const n = prompt('Новое название раздела', s.name); if (n && n.trim()) { await db.sections.update(s.id, { name: n.trim() }); viewSection(id, tab); } };
  $('#addplan').onclick = () => planDialog(p.id, s.id, null, () => viewSection(id, tab));
  $$('[data-plan]').forEach(b => b.onclick = async () => planDialog(p.id, s.id, await db.plans.get(+b.dataset.plan), () => viewSection(id, tab)));
}
const monthsText = n => +n === 12 ? 'год' : +n === 6 ? 'полгода' : +n === 24 ? '2 года' : `${n} мес`;

// Диалог планового обследования (простая форма поверх экрана)
function planDialog(profileId, sectionId, pl, done) {
  const ov = document.createElement('div');
  ov.className = 'sheet';
  ov.innerHTML = `<form class="card sheet-card">
    <h2>${pl ? 'Плановое обследование' : 'Новое плановое обследование'}</h2>
    <label class="f">Что<input class="in" name="name" required value="${esc(pl?.name || '')}" placeholder="Например, Осмотр гинеколога"></label>
    <label class="f">Как часто<select class="in" name="every">${[['', 'Один раз'], [3, 'Раз в 3 месяца'], [6, 'Раз в полгода'], [12, 'Раз в год'], [24, 'Раз в 2 года'], [36, 'Раз в 3 года']].map(([v, t]) => `<option value="${v}" ${String(pl?.everyMonths ?? 12) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="f">Когда было последний раз<input class="in" type="date" name="last" value="${esc(pl?.lastDate || '')}"></label>
    <label class="f">Следующий раз (если пусто — посчитается от прошлого)<input class="in" type="date" name="next" value="${esc(pl?.nextDate || '')}"></label>
    <div class="row">${pl ? '<button type="button" class="btn ghost" id="pldone" style="flex:1">Пройдено сегодня</button>' : ''}<button class="btn" type="submit" style="flex:1">Сохранить</button></div>
    <div class="row"><button type="button" class="btn ghost" id="plcancel" style="flex:1">Отмена</button>${pl ? '<button type="button" class="btn danger" id="pldel" style="flex:1">Удалить</button>' : ''}</div>
  </form>`;
  document.body.appendChild(ov);
  const f = ov.querySelector('form'), close = () => ov.remove();
  ov.querySelector('#plcancel').onclick = close;
  f.onsubmit = async e => {
    e.preventDefault();
    const every = f.every.value ? +f.every.value : null, last = f.last.value || null;
    const next = f.next.value || (last && every ? addMonths(last, every) : null);
    const data = { profileId, sectionId, name: f.name.value.trim(), everyMonths: every, lastDate: last, nextDate: next };
    if (pl) await db.plans.update(pl.id, data); else await db.plans.add(data);
    close(); done();
  };
  const d = ov.querySelector('#pldone');
  if (d) d.onclick = async () => { const t = todayISO(); await db.plans.update(pl.id, { lastDate: t, nextDate: pl.everyMonths ? addMonths(t, pl.everyMonths) : null }); close(); toast('Отмечено'); done(); };
  const x = ov.querySelector('#pldel');
  if (x) x.onclick = async () => { await db.plans.delete(pl.id); close(); done(); };
}

async function viewRecord(id, tab = 'results') {
  const r = await db.records.get(+id);
  if (!r) { location.hash = '#/'; return; }
  const files = await db.files.where('recordId').equals(r.id).toArray();
  const results = await db.results.where('recordId').equals(r.id).toArray();
  const clinic = r.clinicId ? await db.clinics.get(r.clinicId) : null;
  const doctor = r.doctorId ? await db.doctors.get(r.doctorId) : null;
  const sections = await db.sections.bulkGet(r.sectionIds || []);
  const flagged = results.filter(x => x.status === 'low' || x.status === 'high').length;
  const tabs = [['results', 'Показатели'], ['explain', 'Расшифровка'], ['text', 'Текст'], ['notes', 'Заметки']];
  app.innerHTML = `
    <div class="top">${backLink(sections[0] ? '#/section/' + sections[0].id : '#/')}<span class="sub grow">${esc(sections.filter(Boolean).map(s => s.name).join(', '))}</span>
      <a class="pill" href="#/record/edit/${r.id}" style="text-decoration:none;color:inherit">Изменить</a></div>
    <div class="pad stack">
      <div class="stack" style="gap:6px"><span class="tag kind" style="align-self:flex-start">${esc(RECORD_TYPES[r.type] || 'Документ')}</span>
        <h1>${esc(r.title || RECORD_TYPES[r.type])}</h1></div>
      <section class="card" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px">
        <div><div class="sub">Дата</div><div style="font-weight:500">${fmtDate(r.date)}</div></div>
        <div><div class="sub">Клиника</div><div style="font-weight:500">${esc(clinic?.name || '—')}</div></div>
        <div><div class="sub">Врач</div><div style="font-weight:500">${esc(doctor?.name || '—')}</div></div>
        <div><div class="sub">Вне референса</div><div style="font-weight:500">${results.length ? flagged : '—'}</div></div>
      </section>
      ${visitView(r)}
      <section class="stack" style="gap:8px">
        ${files.length ? `<span class="sub">Оригинал${files.length > 1 ? ` · ${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}` : ''}</span>${originalThumbs(files)}` : '<span class="sub">Оригинала нет — запись заполнена вручную.</span>'}
      </section>
      <div class="seg" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" class="${tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('')}</div>
      <section class="card" id="tabbody"></section>
      ${files.length ? '<button type="button" class="btn ghost" id="rerun">Распознать заново</button>' : ''}
      <button type="button" class="btn danger" id="del">Удалить запись</button>
    </div>
    ${nav('')}`;
  const rr = $('#rerun');
  if (rr) rr.onclick = () => rerunRecord(r, files);

  const body = $('#tabbody');
  if (tab === 'results') {
    body.innerHTML = results.length ? `<div>${results.map(x => resultRow(x, '#/metric/' + encodeURIComponent(x.metricId))).join('')}</div>`
      : '<p class="empty">В этой записи нет числовых показателей.</p>';
  } else if (tab === 'text') {
    body.innerHTML = `${r.conclusion ? `<div><div class="sub">Заключение</div><p class="prose" style="margin:4px 0 0;font-weight:500">${esc(r.conclusion)}</p></div>` : ''}
      <div><div class="sub">Распознанный текст</div><p class="prose" style="margin:4px 0 0">${esc(r.text || 'Текст не распознавался.')}</p></div>`;
  } else if (tab === 'notes') {
    body.innerHTML = `<label class="f">Ваши заметки (день цикла, самочувствие, что сказал врач)<textarea class="in" id="notes" rows="6">${esc(r.notes || '')}</textarea></label><span class="sub">Сохраняется автоматически.</span>`;
    $('#notes').oninput = e => { clearTimeout(viewRecord._t); viewRecord._t = setTimeout(() => db.records.update(r.id, { notes: e.target.value }), 400); };
  } else if (tab === 'explain') {
    if (r.explanation) {
      body.innerHTML = `${r.conclusion ? `<div><div class="sub">Заключение врача</div><p class="prose" style="margin:4px 0 0;font-weight:500">${esc(r.conclusion)}</p></div><div style="height:1px;background:var(--soft)"></div>` : ''}
        ${(r.explanation.terms || []).map(t => `<div><div class="between"><span style="font-weight:600">${esc(t.term)}</span><span class="sub">${esc(t.value || '')}</span></div><p style="margin:3px 0 0;font-size:14px;color:#3A404B">${esc(t.plain)}</p></div>`).join('')}
        ${(r.explanation.questions || []).length ? `<div style="background:#F7F2E9;border-radius:12px;padding:10px 12px"><div style="font-weight:600;font-size:14px">Вопросы к врачу</div><ul style="margin:4px 0 0;padding-left:18px;font-size:14px">${r.explanation.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul></div>` : ''}
        <span class="sub">Расшифровка объясняет термины и не заменяет заключение врача.</span>`;
    } else {
      body.innerHTML = `<p class="empty">Расшифровка объяснит термины из протокола простыми словами и подскажет, что уточнить у врача.</p>
        ${Plan.isPlus() ? '' : plusTeaser('Расшифровка терминов — в Плюс', 'Расшифровка терминов')}
        <button type="button" class="btn" id="doexplain" ${r.text && Plan.isPlus() ? '' : 'disabled'}>Расшифровать</button>
        ${r.text ? '' : '<span class="sub">Нужен распознанный текст документа.</span>'}`;
      const b = $('#doexplain');
      if (b) b.onclick = async () => {
        if (!(await Plan.gate('Расшифровка терминов'))) return;
        b.disabled = true; b.textContent = 'Расшифровываю…';
        try {
          const p = await db.profiles.get(r.profileId);
          const data = await api('explain', { text: await anonText(r.text), conclusion: await anonText(r.conclusion || ''), profileKind: p?.kind });
          await db.records.update(r.id, { explanation: data });
          viewRecord(id, 'explain');
        } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Расшифровать'; }
      };
    }
  }
  $$('[data-tab]').forEach(b => b.onclick = () => viewRecord(id, b.dataset.tab));
  bindOriginals();
  if (r.visit) bindVisitView(r, () => viewRecord(id, tab));
  $('#del').onclick = async () => {
    if (!confirm('Удалить запись вместе с файлами и показателями?')) return;
    await deleteRecord(r.id);
    toast('Запись удалена');
    location.hash = sections[0] ? '#/section/' + sections[0].id : '#/';
  };
}

// Правка записи: всё, что распознал ИИ, можно исправить; запись можно перенести или положить в несколько разделов
async function viewRecordEdit(id) {
  const r = await db.records.get(+id);
  if (!r) { location.hash = '#/'; return; }
  const p = await db.profiles.get(r.profileId);
  const sections = (await db.sections.where('profileId').equals(p.id).toArray()).sort((a, b) => a.order - b.order);
  const clinics = await db.clinics.toArray(), doctors = await db.doctors.toArray();
  const clinic = r.clinicId ? await db.clinics.get(r.clinicId) : null, doctor = r.doctorId ? await db.doctors.get(r.doctorId) : null;
  const results = await db.results.where('recordId').equals(r.id).toArray();
  const ref = x => x === null || x === undefined ? '' : String(x);
  draft = { stage: 'edit', profileId: p.id, rows: results.map(x => ({ name: x.rawName, value: x.value, unit: x.unit, refLow: ref(x.refLow), refHigh: ref(x.refHigh), refText: x.refText })) };
  const chosen = new Set(r.sectionIds || []);
  app.innerHTML = `
    <div class="top">${backLink('#/record/' + r.id)}<div class="grow"><div class="sub">${esc(p.name)}</div><h1>Изменить запись</h1></div></div>
    <form id="ref" class="pad stack">
      <section class="card">
        <label class="f">Название<input class="in" name="title" value="${esc(r.title || '')}"></label>
        <label class="f">Тип<select class="in" name="type">${Object.entries(RECORD_TYPES).map(([k, v]) => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="f">Дата<input class="in" type="date" name="date" value="${esc(r.date || '')}"></label>
        <label class="f">Клиника<input class="in" name="clinic" list="clist" value="${esc(clinic?.name || '')}"></label>
        <label class="f">Врач<input class="in" name="doctor" list="dlist" value="${esc(doctor?.name || '')}"></label>
        <datalist id="clist">${clinics.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>
        <datalist id="dlist">${doctors.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>
        <label class="f">Заключение<textarea class="in" name="conclusion">${esc(r.conclusion || '')}</textarea></label>
      </section>
      ${visitEditor(r.visit, hasVisit(r.visit) || VISIT_TYPES.has(r.type))}
      <section class="card"><h2>Разделы</h2>
        <span class="sub" style="margin-top:-6px">Отметьте один или несколько. Снимите отметку, чтобы убрать запись из раздела.</span>
        <div class="row" style="flex-wrap:wrap;gap:8px">${sections.map(s => `<label class="pill ${chosen.has(s.id) ? 'on' : ''}"><input type="checkbox" name="sec" value="${s.id}" ${chosen.has(s.id) ? 'checked' : ''} hidden>${esc(s.name)}</label>`).join('')}</div>
      </section>
      <section class="card">
        <div class="between"><h2>Показатели · ${draft.rows.length}</h2><button type="button" class="linkbtn" id="addrow">+ Добавить</button></div>
        <div class="rtable" id="rows"></div>
      </section>
      <button class="btn" type="submit">Сохранить изменения</button>
    </form>`;
  drawRows(p);
  bindVisitEditor($('#ref select[name=type]'));
  $$('label.pill input[name=sec]').forEach(i => i.onchange = () => i.parentElement.classList.toggle('on', i.checked));
  $('#addrow').onclick = () => { syncRows(); draft.rows.push({ name: '', value: '', unit: '', refLow: '', refHigh: '' }); drawRows(p); };
  $('#ref').onsubmit = async e => {
    e.preventDefault(); syncRows();
    const fd = new FormData(e.target);
    let sectionIds = fd.getAll('sec').map(Number);
    if (!sectionIds.length) { const other = sections.find(s => s.name === 'Прочее'); if (other) sectionIds = [other.id]; else { toast('Отметьте хотя бы один раздел'); return; } }
    const date = fd.get('date') || null;
    const clinicId = await getOrCreateByName(db.clinics, fd.get('clinic'));
    const doctorId = await getOrCreateByName(db.doctors, fd.get('doctor'));
    await db.transaction('rw', db.records, db.results, async () => {
      await db.records.update(r.id, { title: fd.get('title').trim(), type: fd.get('type'), date, clinicId, doctorId, conclusion: (fd.get('conclusion') || '').trim(), sectionIds });
      await db.results.where('recordId').equals(r.id).delete();
      for (const row of draft.rows.filter(x => String(x.name).trim() && String(x.value).trim()))
        await db.results.add({ recordId: r.id, profileId: p.id, date, ...Metrics.normalizeResult(row, p) });
    });
    const visit = readVisit(fd);
    if (visit && r.visit?.reminderId) visit.reminderId = r.visit.reminderId;
    if (visit) await applyVisit(p.id, r.id, visit, fd.get('doctor'), date); else if (r.visit) await db.records.update(r.id, { visit: null });
    draft = null;
    toast('Сохранено');
    location.hash = '#/record/' + r.id;
  };
}

async function viewMetric(arg, range = 'all') {
  const [metricId, qs] = arg.split('?');
  const pid = +new URLSearchParams(qs || '').get('p');
  if (pid) { const pp = await db.profiles.get(pid); if (pp) { settings.space = spaceOf(pp); settings.profileId = pid; } }
  const p = await currentProfile();
  if (!p) { location.hash = '#/'; return; }
  const allRows = (await db.results.where('[profileId+metricId]').equals([p.id, metricId]).toArray())
    .filter(r => r.num !== null).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const cut = range === '1y' ? addMonths(todayISO(), -12) : range === '3y' ? addMonths(todayISO(), -36) : '';
  const rows = allRows.filter(r => !cut || (r.date || '') >= cut);
  const reminders = (await db.reminders.where('profileId').equals(p.id).toArray()).filter(r => r.metricId === metricId && !r.done);
  const m = Metrics.byId(metricId);
  const name = Metrics.nameFor(metricId, rows[0]?.rawName);
  const last = rows[rows.length - 1];
  app.innerHTML = `
    <div class="top">${backLink('javascript:history.back()')}<span class="sub grow">${esc(p.name)}${m?.group ? ' · ' + esc(m.group) : ''}</span></div>
    <div class="pad stack">
      <div class="stack" style="gap:6px">
        <h1>${esc(name)}</h1>
        ${last ? `<div class="row" style="gap:8px;align-items:baseline"><span class="val ${last.status}" style="font-size:40px">${fmtNum(last.num)}</span><span class="sub" style="font-size:15px">${esc(last.unit)} · ${fmtDate(last.date)}</span></div>
          ${last.status === 'low' || last.status === 'high' ? `<span class="tag ${last.status}" style="align-self:flex-start">${STATUS_TEXT[last.status]}</span>` : ''}` : ''}
      </div>
      <section class="card">
        ${allRows.length > 1 ? `<div class="row" style="gap:6px">${[['1y', '1 год'], ['3y', '3 года'], ['all', 'Всё время']].map(([k, t]) => `<button type="button" class="pill ${range === k ? 'on' : ''}" data-range="${k}">${t}</button>`).join('')}</div>` : ''}
        ${rows.length > 1 ? chart(rows) : '<p class="empty">График появится, когда будет хотя бы два значения' + (allRows.length > 1 ? ' за этот период' : '') + '.</p>'}</section>
      ${reminders.map(r => `<section class="card" style="background:var(--accent-soft);flex-direction:row;align-items:center"><span class="grow"><b>${esc(r.title)}</b><br><span class="sub">${fmtDate(r.date)} · ${relDays(r.date)}</span></span><button type="button" class="pill" data-rdone="${r.id}">Сдано</button></section>`).join('')}
      <button type="button" class="btn ghost" id="remind">Напомнить о пересдаче</button>
      <section class="card" id="info"></section>
      ${m?.tip ? `<section class="card"><h2>Как отслеживать</h2><p style="margin:0;font-size:14px;line-height:1.5">${esc(m.tip)}</p><span class="sub">Подсказка не заменяет консультацию врача.</span></section>` : ''}
      <section class="card"><h2>Все значения</h2>
        ${allRows.slice().reverse().map(r => r.recordId ? `<a class="row" href="#/record/${r.recordId}" style="text-decoration:none;color:inherit;min-height:44px">
          <span class="grow">${fmtDate(r.date)}</span><span class="val ${r.status}">${fmtNum(r.num)}</span><span class="sub">${esc(r.unit)}</span></a>`
          : `<div class="row" style="min-height:44px"><span class="grow">${fmtDate(r.date)} <span class="sub">· вручную</span></span><span class="val ${r.status}">${fmtNum(r.num)}</span><span class="sub">${esc(r.unit)}</span><button type="button" class="pill" data-delres="${r.id}" aria-label="Удалить">✕</button></div>`).join('') || '<p class="empty">Значений пока нет.</p>'}
      </section>
    </div>
    ${nav('dynamics')}`;
  $$('[data-range]').forEach(b => b.onclick = () => viewMetric(arg, b.dataset.range));
  $('#remind').onclick = () => reminderDialog(p.id, metricId, name);
  $$('[data-rdone]').forEach(b => b.onclick = async () => { await db.reminders.update(+b.dataset.rdone, { done: true }); viewMetric(arg, range); });
  $$('[data-delres]').forEach(b => b.onclick = async () => { if (confirm('Удалить это измерение?')) { await db.results.delete(+b.dataset.delres); viewMetric(arg, range); } });
  renderMetricInfo(metricId, name, last?.unit || m?.unit || '', p.kind);
}

// «Что это за показатель»: ИИ-справка, кэшируется на телефоне — платим один раз за показатель
async function renderMetricInfo(metricId, name, unit, kind, force = false) {
  const box = $('#info'); if (!box) return;
  const audience = kind === 'pet' ? 'pet' : kind === 'child' ? 'child' : 'adult';
  const key = `info:${audience}:${metricId}`;
  let cached = force ? null : await db.kv.get(key);
  if (!cached && !Plan.isPlus()) { box.innerHTML = `<h2>Что это за показатель</h2>${plusTeaser('Справка о показателе простыми словами — в Плюс', 'Справка о показателе')}`; return; }
  if (!cached) {
    box.innerHTML = `<h2>Что это за показатель</h2><p class="empty">Загружаю справку…</p>`;
    try {
      const data = await api('metric_info', { name, unit, profileKind: kind });
      cached = { key, value: data, at: new Date().toISOString() };
      await db.kv.put(cached);
    } catch (e) {
      box.innerHTML = `<h2>Что это за показатель</h2><p class="empty">${esc(e.message)}</p><button type="button" class="btn ghost" id="inforetry">Попробовать ещё раз</button>`;
      $('#inforetry').onclick = () => renderMetricInfo(metricId, name, unit, kind, true);
      return;
    }
  }
  if ($('#info') !== box) return; // пользователь уже ушёл с экрана
  const i = cached.value;
  const block = (title, text) => text ? `<div><div style="font-weight:600;font-size:14px">${title}</div><p style="margin:2px 0 0;font-size:14px;line-height:1.5;color:#2B303A">${esc(text)}</p></div>` : '';
  box.innerHTML = `
    <h2>Что это за показатель</h2>
    ${i.what ? `<p style="margin:0;font-size:14px;line-height:1.5">${esc(i.what)}</p>` : ''}
    ${block('Что показывает', i.why)}
    ${block('Бывает выше нормы', i.high)}
    ${block('Бывает ниже нормы', i.low)}
    ${block('Как подготовиться', i.prep)}
    ${(i.related || []).length ? `<div><div style="font-weight:600;font-size:14px">Обычно смотрят вместе</div><div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px">${i.related.map(r => {
      const rm = Metrics.match(r);
      return rm ? `<a class="pill" href="#/metric/${encodeURIComponent(rm.id)}" style="text-decoration:none;color:inherit">${esc(r)}</a>` : `<span class="pill" style="cursor:default">${esc(r)}</span>`;
    }).join('')}</div></div>` : ''}
    <div class="between"><span class="sub">Общая справка, не оценка вашего результата. Её стоит обсудить с врачом.</span>
      <button type="button" class="linkbtn" id="inforefresh" style="flex:none">Обновить</button></div>`;
  $('#inforefresh').onclick = () => renderMetricInfo(metricId, name, unit, kind, true);
}

function chart(rows) {
  const W = 340, H = 190, pl = 14, pr = 14, pt = 18, pb = 30;
  const vals = rows.map(r => r.num);
  const lo = rows[rows.length - 1].refLow, hi = rows[rows.length - 1].refHigh;
  let min = Math.min(...vals, lo ?? Infinity), max = Math.max(...vals, hi ?? -Infinity);
  if (hi !== null && hi > max * 1.6) max = Math.max(...vals) * 1.4; // не даём широкой норме сплющить график
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.12; min -= pad; max += pad;
  const x = i => pl + (rows.length === 1 ? 0 : i * (W - pl - pr) / (rows.length - 1));
  const y = v => pt + (H - pt - pb) * (1 - (v - min) / (max - min));
  const clampY = v => Math.max(pt, Math.min(H - pb, y(v)));
  const band = (lo !== null || hi !== null) ? `<rect x="${pl}" width="${W - pl - pr}" y="${clampY(hi ?? max)}" height="${Math.max(0, clampY(lo ?? min) - clampY(hi ?? max))}" fill="#E8F2EC"/>` : '';
  const color = s => s === 'low' ? '#2457A6' : s === 'high' ? '#A9470C' : '#2E7D5B';
  const label = d => { const [yy, mm] = (d || '').split('-'); return yy ? `${MONTHS[+mm - 1]} ${yy.slice(2)}` : ''; };
  const step = Math.ceil(rows.length / 6);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="График значений по датам">
    ${band}
    <polyline points="${rows.map((r, i) => `${x(i)},${y(r.num)}`).join(' ')}" fill="none" stroke="#5B6270" stroke-width="2" stroke-linejoin="round"/>
    ${rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.num)}" r="4.5" fill="${color(r.status)}"/>
      <text x="${x(i)}" y="${y(r.num) - 9}" font-size="10" text-anchor="middle" fill="#5B6270">${fmtNum(r.num)}</text>
      ${i % step === 0 || i === rows.length - 1 ? `<text x="${x(i)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#5B6270">${label(r.date)}</text>` : ''}`).join('')}
  </svg>`;
}

// ---------- загрузка ----------
let draft = null;

function drawRows(p) {
  $('#rows').innerHTML = draft.rows.map((r, i) => {
    const n = Metrics.normalizeResult(r, p);
    const known = Metrics.match(r.name);
    return `<div class="rrow" data-i="${i}">
      <input class="in" data-k="name" value="${esc(r.name)}" aria-label="Показатель" placeholder="Показатель">
      <input class="in" data-k="value" value="${esc(r.value)}" aria-label="Значение" placeholder="Знач." style="font-weight:700;color:${n.status === 'low' ? 'var(--low)' : n.status === 'high' ? 'var(--high)' : 'inherit'}">
      <input class="in" data-k="unit" value="${esc(r.unit)}" aria-label="Единицы" placeholder="Ед.">
      <button type="button" class="x" data-del="${i}" aria-label="Удалить строку">✕</button>
      <div class="meta">Норма <input class="in" data-k="refLow" value="${esc(r.refLow ?? '')}" aria-label="Норма от" placeholder="от"> – <input class="in" data-k="refHigh" value="${esc(r.refHigh ?? '')}" aria-label="Норма до" placeholder="до">
        ${n.status === 'low' || n.status === 'high' ? `<span class="tag ${n.status}">${n.status === 'low' ? '↓' : '↑'}</span>` : ''}
        ${!known && r.name ? '<span class="tag" style="background:var(--soft)">новый</span>' : ''}${r.refText && r.refLow == null && r.refHigh == null ? ` ${esc(r.refText)}` : ''}</div>
    </div>`;
  }).join('') || '<p class="empty">Числовых показателей не найдено — это нормально для протоколов и заключений.</p>';
  $$('[data-del]').forEach(b => b.onclick = () => { syncRows(); draft.rows.splice(+b.dataset.del, 1); drawRows(p); });
  // перерисовку откладываем: change приходит в момент потери фокуса, и замена узлов прямо в нём ломает браузер
  $$('#rows .rrow input').forEach(i => i.onchange = () => { syncRows(); setTimeout(() => { if ($('#rows') && draft) drawRows(p); }, 0); });
}
function syncRows() {
  $$('#rows .rrow').forEach(row => {
    const r = draft.rows[+row.dataset.i];
    $$('input[data-k]', row).forEach(inp => r[inp.dataset.k] = inp.value);
  });
}

// ---------- настройки ----------
async function exportArchive() {
  toast('Готовлю архив…');
  const blob = await exportAll();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `healthy-family-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function wipeAll() {
  if (!confirm('Удалить с этого телефона все профили, записи, файлы и настройки? Облачная копия, если есть, останется.')) return;
  if (prompt('Чтобы подтвердить, напишите: удалить') !== 'удалить') return;
  await db.delete(); localStorage.clear();
  location.hash = '#/'; location.reload();
}
async function viewSettings() {
  let persisted = false, usage = '';
  if (navigator.storage?.persisted) persisted = await navigator.storage.persisted();
  if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); usage = (e.usage / 1024 / 1024).toFixed(1) + ' МБ'; }
  const profiles = await db.profiles.toArray();
  app.innerHTML = `
    <div class="top"><h1 class="grow">Настройки</h1></div>
    <div class="pad stack">
      <a class="card plus-card" href="#/plus"><div class="between"><h2>Healthy Family Плюс</h2><span class="plus-badge">${Plan.isPlus() ? 'включён' : 'ИИ'}</span></div>
        <span class="sub">${Plan.isPlus() ? esc(Plan.untilText || 'Ключ принят') + ' · ИИ видит только обезличенный текст' : 'ИИ сам переносит показатели из бланков. Имена и номера документов не покидают телефон.'}</span></a>
      ${Plan.isOwner() ? `<section class="card"><h2>Почта</h2>
        <p class="sub" style="margin:0">Почтовый агент сам забирает письма с анализами и шифрует их ключом этого телефона. Прочитать их может только этот телефон.</p>
        <div id="mailkey"></div>
        <a class="btn ghost" href="#/inbox">Входящие из почты</a>
      </section>` : ''}
      ${Plan.isPlus() ? await backupCard() : `<section class="card"><h2>Резервная копия в облаке</h2><p class="sub" style="margin:0">Сейчас данные есть только в этом телефоне. Скачивайте архив файлом ниже или включите зашифрованную копию в облаке.</p>${plusTeaser('Автоматическая копия в облаке — в Плюс', 'Копия в облаке')}</section>`}
      <section class="card"><h2>Данные на телефоне</h2>
        <div class="between"><span>Занято</span><span class="sub">${usage || '—'}</span></div>
        <div class="between"><span>Защита от автоочистки</span><span class="tag ${persisted ? 'normal' : 'high'}">${persisted ? 'Включена' : 'Не включена'}</span></div>
        ${persisted ? '' : '<button type="button" class="btn ghost" id="persist">Включить защиту</button><span class="sub">Если браузер не разрешает — установите приложение на главный экран и попробуйте снова.</span>'}
        <button type="button" class="btn ghost" id="export">Скачать весь архив одним файлом</button>
        <a class="btn ghost" href="#/dupes">Найти одинаковые документы</a>
        <a class="btn ghost" href="#/rerun">Распознать заново старые записи</a>
        <label class="btn ghost" style="cursor:pointer">Восстановить из файла<input type="file" id="import" accept=".json,application/json" hidden></label>
        <span class="sub">Файл архива — дополнительная страховка к облачной копии. Он не зашифрован, поэтому храните его в надёжном месте.</span>
      </section>
      <section class="card"><h2>Профили</h2>
        ${profiles.map(x => `<a class="between" href="#/profile/${x.id}" style="text-decoration:none;color:inherit;min-height:40px;align-items:center"><span>${esc(x.name)}</span><span class="sub">${x.kind === 'pet' ? 'питомец' : x.kind === 'child' ? 'ребёнок' : 'взрослый'} · анамнез ›</span></a>`).join('')}
        <a class="btn ghost" href="#/profile/new">Добавить профиль</a>
      </section>
      <section class="card stack" style="gap:10px"><h2>Помощь</h2>
        <a class="between doclink" href="#/faq"><span>Вопросы и ответы</span><span>›</span></a>
        <a class="between doclink" href="#/tour"><span>Обучение</span><span>›</span></a>
        <a class="between doclink" href="#/legal"><span>Документы и данные<br><span class="sub">Соглашение, политика, согласия, удаление</span></span><span>›</span></a>
      </section>
      <button type="button" class="btn ghost" id="checkupd">Проверить обновления</button>
      <button type="button" class="btn danger" id="wipe">Удалить все данные на телефоне</button>
      <p class="sub" style="text-align:center">Версия ${APP_VERSION} · схема базы ${db.verno}</p>
    </div>
    ${nav('settings')}`;
  const drawKey = async () => {
    const kp = await MailKey.get();
    const box = $('#mailkey'); if (!box) return;
    if (!kp) {
      box.innerHTML = '<button type="button" class="btn" id="mkcreate" style="width:100%">Создать ключ почты</button>';
      $('#mkcreate').onclick = async () => { await MailKey.create(); drawKey(); };
      return;
    }
    const pub = await MailKey.publicB64(kp);
    box.innerHTML = `<label class="f">Публичный ключ — вставьте его в настройки почтового агента<textarea class="in" readonly rows="3" style="font-size:11px">${esc(pub)}</textarea></label>
      <button type="button" class="btn ghost" id="mkcopy" style="width:100%">Скопировать ключ</button>`;
    $('#mkcopy').onclick = async () => { try { await navigator.clipboard.writeText(pub); toast('Ключ скопирован'); } catch (e) { $('#mailkey textarea').select(); } };
  };
  if (Plan.isOwner()) drawKey();
  $('#wipe').onclick = wipeAll;
  const ps = $('#persist');
  if (ps) ps.onclick = async () => { const ok = await navigator.storage.persist(); toast(ok ? 'Защита включена' : 'Браузер пока не разрешил'); viewSettings(); };
  bindBackupCard(() => viewSettings());
  $('#checkupd').onclick = async () => {
    toast('Проверяю…');
    try {
      const r = await fetch('app.js', { cache: 'no-store' }); const t = await r.text();
      const v = (t.match(/APP_VERSION = '([^']+)'/) || [])[1];
      if (v && v !== APP_VERSION) { toast('Найдена версия ' + v + ', обновляю…'); if (swReg) await swReg.update(); setTimeout(() => location.reload(), 1500); }
      else toast('У вас последняя версия ' + APP_VERSION);
    } catch (e) { toast('Нет интернета — проверьте позже'); }
  };
  $('#export').onclick = exportArchive;
  $('#import').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!confirm('Текущие данные на телефоне будут заменены данными из файла. Продолжить?')) return;
    try { await importAll(f); toast('Архив восстановлен'); render(); } catch (err) { toast(err.message); }
  };
}

// ---------- роутер ----------
const routes = [
  [/^#?\/?$/, viewHome],
  [/^#\/sections$/, viewSections],
  [/^#\/alerts$/, viewAlerts],
  [/^#\/kind\/(\w+)$/, viewKind],
  [/^#\/section\/(\d+)$/, viewSection],
  [/^#\/record\/(\d+)$/, viewRecord],
  [/^#\/record\/edit\/(\d+)$/, viewRecordEdit],
  [/^#\/sections\/edit$/, viewSectionsEdit],
  [/^#\/profile\/edit\/(\d+)$/, viewProfileEdit],
  [/^#\/metric\/(.+)$/, m => viewMetric(decodeURIComponent(m))],
  [/^#\/calendar/, viewCalendar],
  [/^#\/backup\/restore$/, viewBackupRestore],
  [/^#\/dynamics$/, viewDynamics],
  [/^#\/measure\/new$/, viewMeasureNew],
  [/^#\/meds\/(\d+)$/, viewMeds],
  [/^#\/med\/new\/(\d+)$/, pid => viewMedForm('new', pid)],
  [/^#\/med\/(\d+)$/, id => viewMedForm('edit', id)],
  [/^#\/vaccines\/(\d+)$/, viewVaccines],
  [/^#\/vaccine\/new\/(\d+)$/, pid => viewVaccineForm('new', pid)],
  [/^#\/vaccine\/(\d+)$/, id => viewVaccineForm('edit', id)],
  [/^#\/cycle\/(\d+)$/, viewCycle],
  [/^#\/pollen\/(\d+)$/, viewPollen],
  [/^#\/emergency\/(\d+)$/, viewEmergency],
  [/^#\/summary\/(\d+)$/, viewSummary],
  [/^#\/upload/, viewUpload],
  [/^#\/plus/, viewPlus],
  [/^#\/dupes$/, viewDupes],
  [/^#\/search/, viewSearch],
  [/^#\/rerun/, viewRerun],
  [/^#\/rx-list\/(\d+)$/, viewRx],
  [/^#\/rx\/new\/(\d+)$/, id => viewRxForm('new', id)],
  [/^#\/rx\/(\d+)$/, id => viewRxForm('edit', id)],
  [/^#\/faq$/, viewFaq],
  [/^#\/tour$/, () => viewTour(true)],
  [/^#\/legal\/(\w+)$/, id => Legal.view(id)],
  [/^#\/legal$/, () => Legal.hub()],
  [/^#\/settings$/, viewSettings],
  [/^#\/inbox$/, viewInbox],
  [/^#\/docs\/(\d+)$/, viewDocs],
  [/^#\/doc\/new\/(\d+)$/, pid => viewDocForm('new', pid)],
  [/^#\/doc\/edit\/(\d+)$/, id => viewDocForm('edit', id)],
  [/^#\/doc\/(\d+)$/, viewDoc],
  [/^#\/profile\/new/, viewProfileNew],
  [/^#\/profile\/(\d+)$/, viewProfile],
  [/^#\/history\/new\/(\w+)\/(\d+)$/, (k, pid) => viewHistoryForm('new', k, pid)],
  [/^#\/history\/(\d+)$/, id => viewHistoryForm(id)]
];
async function render() {
  const hash = location.hash || '#/';
  // первый запуск: обучение → условия → профиль. Документы и вопросы открываются и до принятия.
  const free = /^#\/(legal|faq|tour)/.test(hash);
  if (!free && !Tour.done && !(await db.profiles.count())) return viewTour();
  if (!free && !Terms.accepted) return viewTerms();
  if (!hash.startsWith('#/upload') && draft && draft.stage !== 'review') draft = null;
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) { window.scrollTo(0, 0); return fn(...m.slice(1)); }
  }
  location.hash = '#/';
}
window.addEventListener('hashchange', render);

// ---------- установка и обновления ----------
const Install = {
  prompt: null,
  get standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  get platform() {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
    if (/Android/.test(ua)) {
      if (/SamsungBrowser|YaBrowser|YaApp|OPR|Firefox|Telegram|Instagram|FBAN|FBAV|VKAndroidApp|; wv\)/.test(ua)) return 'android-other';
      return 'android-chrome';
    }
    return 'desktop';
  },
  // карточка-подсказка: показывается, пока приложение открыто во вкладке браузера
  card() {
    if (this.standalone) return '';
    const p = this.platform;
    let body;
    if (p === 'android-chrome') body = this.prompt
      ? '<p class="sub" style="margin:0">Установите Healthy Family как отдельное приложение — с иконкой на рабочем столе и без адресной строки.</p><button type="button" class="btn" id="doinstall">Установить приложение</button>'
      : '<p class="sub" style="margin:0">Чтобы установить: меню <b>⋮</b> → <b>«Установить приложение»</b>. Если пункта нет, обновите страницу и подождите несколько секунд.</p>';
    else if (p === 'android-other') body = '<p class="sub" style="margin:0">Ссылка открыта не в Chrome — здесь приложение не установится. Скопируйте адрес и откройте его в <b>Google Chrome</b>.</p><button type="button" class="btn ghost" id="copyurl">Скопировать адрес</button>';
    else if (p === 'ios') body = '<p class="sub" style="margin:0">Откройте ссылку в <b>Safari</b> → кнопка <b>«Поделиться»</b> → <b>«На экран „Домой“»</b>. Пользуйтесь приложением только с иконки: так данные хранятся надёжно.</p>';
    else body = '<p class="sub" style="margin:0">Healthy Family рассчитано на телефон. Откройте этот адрес на телефоне в Chrome (Android) или Safari (iPhone).</p>';
    return `<section class="card" id="installcard" style="background:var(--accent-soft)"><h2>Установите приложение</h2>${body}</section>`;
  },
  bind() {
    const b = $('#doinstall');
    if (b) b.onclick = async () => { const p = this.prompt; this.prompt = null; await p.prompt(); render(); };
    const c = $('#copyurl');
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0]); toast('Адрес скопирован — вставьте его в Chrome'); } catch (e) { toast(location.href.split('#')[0]); } };
  }
};
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); Install.prompt = e; if ($('#installcard')) render(); });
window.addEventListener('appinstalled', () => { Install.prompt = null; toast('Приложение установлено — открывайте его с иконки'); });

let swReg = null;
async function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  // новая версия взяла управление → один раз перезагружаемся, чтобы показать её
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading || (draft && (draft.stage === 'review' || draft.busy))) return;
    reloading = true; location.reload();
  });
  try { swReg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); } catch (e) { return; }
  // проверяем обновления при каждом возвращении в приложение и раз в час
  const check = () => swReg && swReg.update().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(check, 60 * 60 * 1000);
}
function announceVersion() {
  const prev = localStorage.getItem('seenVersion');
  if (prev && prev !== APP_VERSION) toast('Приложение обновлено до версии ' + APP_VERSION);
  localStorage.setItem('seenVersion', APP_VERSION);
}

(async function start() {
  await Metrics.load();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  setupUpdates();
  if (Plan.isPlus()) Backup.init();
  render();
  Plan.refresh();
  announceVersion();
})();
