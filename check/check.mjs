// 檢查 SDGW 有沒有新內容、有沒有漏翻。
//   node check.mjs         比對線上資料與 state.json，印出 JSON 報告（不寫入）
//   node check.mjs --save  同上，並把目前線上資料存成新的基準
//   加 --from <資料夾>      改讀本機的 main.js / origs.json / sim-data.json（測試用）
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE = 'https://sd.yongpu.net';
const STATE = fileURLToPath(new URL('state.json', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../sdgw-zh-tw.user.js', import.meta.url));
const PUBLISHED = 'https://update.greasyfork.org/scripts/613263/script.meta.js';
const HANGUL = /[가-힣]/;
const arg = process.argv.indexOf('--from');
const from = arg > 0 ? process.argv[arg + 1] : null;

async function get(path) {
  const r = await fetch(path.startsWith('http') ? path : SITE + path, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${path} → HTTP ${r.status}`);
  return r.text();
}
async function load() {
  if (from) return ['main.js', 'origs.json', 'sim-data.json'].map(f => fs.readFileSync(`${from}/${f}`, 'utf8'));
  const html = await get('/');
  const v = /name="orig-v" content="(\w+)"/.exec(html)?.[1];
  // 程式拆成多個檔案：從首頁開始，連同互相引用的檔案全部讀進來
  const js = new Map(), scan = t => [...t.matchAll(/(?:\/?assets|\.)\/([\w.-]+\.js)\b/g)].map(m => m[1]);
  for (let todo = scan(html); todo.length;) {
    const names = [...new Set(todo)].filter(n => !js.has(n));
    const texts = await Promise.all(names.map(n => get('/assets/' + n)));
    names.forEach((n, i) => js.set(n, texts[i]));
    todo = texts.flatMap(scan).filter(n => !js.has(n));
  }
  if (!js.size || !v) throw new Error('首頁格式變了，找不到主程式或資料版本');
  // 資料檔被網站擋下（403）時只比對介面文字，不重試也不繞過
  const data = await Promise.all([get('/orig/assets/origs.json'), get(`/orig/o-${v}/data/sim-data.json`)])
    .catch(e => { if (/HTTP 403$/.test(e.message)) return []; throw e; });
  return [[...js.values()].join('\n'), ...data];
}

// 只用正規式讀字串，不執行網站的程式碼
function uiStrings(js) {
  const str = '"((?:[^"\\\\]|\\\\.)*)"|`((?:[^`\\\\$]|\\\\.|\\$(?!\\{))*)`';
  const re = new RegExp(`[{,](?:${str}|([\\w가-힣]+)):(?:${str})`, 'g');
  const un = s => s.replace(/\\(?:u([0-9a-f]{4})|(.))/gis, (_, u, c) => u ? String.fromCharCode(parseInt(u, 16)) : ({ n: '\n', t: '\t' })[c] ?? c);
  const out = {};
  for (const m of js.matchAll(re)) {
    const k = un(m[1] ?? m[2] ?? m[3]), v = un(m[4] ?? m[5]).trim();
    if (HANGUL.test(k) && !HANGUL.test(v) && /[A-Za-z]/.test(v)) out['ui:' + k] = v;
  }
  return out;
}

// 每個項目 → 英文介面上實際顯示的文字（沒有英文就是韓文）
function collect([js, origsText, simText], old) {
  if (!simText) { // 其餘項目沿用基準，才不會被當成移除，--save 也不會弄丟
    if (!old) throw new Error('資料檔被擋（403），而且沒有基準可以沿用');
    return { ...Object.fromEntries(Object.entries(old.texts).filter(([k]) => !k.startsWith('ui:'))), ...uiStrings(js) };
  }
  const o = JSON.parse(origsText), O = JSON.parse(simText).SimConfig.original, out = uiStrings(js);
  const plain = s => s.replace(/\s*\(커스텀\s*\d+\)/g, '');
  for (const [i, ko] of Object.entries(o.names)) out['machine:' + o.machines[i]] = plain(o.namesEn[i] ?? ko);
  const weapon = t => {
    if (!t) return;
    const s = o.weaponsEn[t.id] ?? t.name;
    if (s) out['weapon:' + t.id] = s;
    (t.chargeLevels ?? []).forEach(weapon);
  };
  O.machines.forEach((m, i) => { if (m && o.names[i]) (m.weapons ?? []).forEach(weapon); });
  for (const f of O.forms ?? []) {
    if (!f) continue;
    if (f.name) out['form:' + f.id] = plain(f.name).replace(/ \(R\)$/, ''); // (R) 是變形形態的內部標記
    (f.weapons ?? []).forEach(weapon);
  }
  const used = new Set([...O.machines.filter((m, i) => m && o.names[i]), ...(O.forms ?? []).filter(Boolean)].flatMap(m => [m.skill1, m.skill2]));
  for (const s of O.skills ?? []) if (s && used.has(s.id)) { const n = o.skillsEn[s.id] ?? s.name; if (n) out['skill:' + s.id] = n; }
  return out;
}

const src = fs.readFileSync(SCRIPT, 'utf8');
const hook = src.replace('  fix(document.body);', '  globalThis.X = { DICT, tr }; return;\n  fix(document.body);');
if (hook === src) throw new Error('腳本結構變了，找不到 fix(document.body)');
(0, eval)(hook);
const { DICT, tr } = globalThis.X;
const keys = new Set(Object.keys(DICT).map(k => k.trim()));
const missing = (k, s) => k.startsWith('ui:') ? !keys.has(s) : HANGUL.test(tr(s)) || (/[A-Za-z]{2,}/.test(s) && tr(s) === s);

const old = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
const loaded = await load();
const now = collect(loaded, old);
const count = o => Object.keys(o).reduce((c, k) => (c[k.split(':')[0]] = (c[k.split(':')[0]] ?? 0) + 1, c), {});
const counts = count(now);
if (old) for (const [t, n] of Object.entries(count(old.texts))) if ((counts[t] ?? 0) < n * 0.8) throw new Error(`${t} 從 ${n} 筆變成 ${counts[t] ?? 0} 筆，網站格式可能變了，不更新基準`);

const known = new Set(old?.known ?? []);
const report = { notChecked: loaded[2] ? [] : ['machine', 'weapon', 'form', 'skill'], counts, added: [], koreanToEnglish: [], changed: [], removed: [], untranslated: [] };
for (const [k, s] of Object.entries(now)) {
  const was = old?.texts[k];
  if (old && was === undefined) report.added.push({ id: k, text: s, zh: missing(k, s) ? null : tr(s) });
  else if (old && was !== s) (HANGUL.test(was) && !HANGUL.test(s) ? report.koreanToEnglish : report.changed)
    .push({ id: k, was, text: s, previousZh: tr(was), zh: missing(k, s) ? null : tr(s) });
}
if (old) report.removed = Object.keys(old.texts).filter(k => !(k in now));
const miss = new Map();
for (const [k, s] of Object.entries(now)) if (missing(k, s)) miss.set(s, [...(miss.get(s) ?? []), k]);
report.untranslated = [...miss].filter(([s]) => !known.has(s)).map(([text, ids]) => ({ text, ids: ids.slice(0, 3) }));

const version = s => /@version\s+(\S+)/.exec(s)?.[1];
report.localVersion = version(src);
report.publishedVersion = from ? null : await get(PUBLISHED).then(version, e => '查詢失敗：' + e.message);

if (process.argv.includes('--save')) {
  fs.writeFileSync(STATE + '.tmp', JSON.stringify({ texts: now, known: [...miss.keys()] }, null, 0));
  fs.renameSync(STATE + '.tmp', STATE);
  report.saved = true;
}
console.log(JSON.stringify(report, null, 1));
