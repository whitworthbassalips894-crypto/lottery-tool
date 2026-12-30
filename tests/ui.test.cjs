'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const snapshot = require('../data/draws.json');

// 轻量假 DOM：沿用原有夹具，另外支持 value/hidden/placeholder 赋值与 vm 直接调用页面函数。
function setup(remote, builtin) {
  const local = builtin || snapshot;
  const elems = new Map();
  const store = new Map([['kl8_manual_draws_v1', 'sensitive'], ['kl8_recommended_budget_v1', '10'], ['other_app', 'keep']]);
  const get = id => {
    if (!elems.has(id)) {
      const e = {
        id, textContent: '', innerHTML: '', value: '', placeholder: '', hidden: false, disabled: false,
        style: {}, events: {}, className: '',
        addEventListener(name, fn) { this.events[name] = fn; },
        setAttribute() {}, querySelectorAll() { return []; }, remove() {}, select() {}, focus() {}
      };
      elems.set(id, e);
    }
    return elems.get(id);
  };
  const document = { getElementById: get, createElement: get, body: { append() {} }, execCommand() { return true; } };
  const storage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const clipboard = [];
  const sandbox = {
    document, localStorage: storage,
    navigator: { clipboard: { writeText: async text => clipboard.push(text) } },
    location: { protocol: 'http:' },
    fetch: async url => ({ ok: true, status: 200, json: async () => (String(url).startsWith('http') ? remote : local) }),
    setTimeout: () => 0, clearTimeout: () => {}, console
  };
  vm.createContext(sandbox);
  for (const f of ['src/engine.js', 'src/data.js', 'src/app.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), sandbox, { filename: f });
  const call = (expr, file = 'inline.js') => vm.runInContext(expr, sandbox, { filename: file });
  return { sandbox, get, store, clipboard, call };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const count = (html, needle) => String(html).split(needle).length - 1;
const NEXT = { id: '2026-327', date: '2026-11-23', numbers: [3, 11, 22, 35, 41, 48], special: 7 };
const remoteWithNext = { ...snapshot, updatedAt: '2026-11-23T22:00:00.000Z', latestId: '2026-327', draws: [NEXT, ...snapshot.draws] };

test('页面初始化：清除旧快乐8数据、展示最新一期含第7位特码', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  assert.equal(ctx.store.has('kl8_manual_draws_v1'), false);
  assert.equal(ctx.store.has('kl8_recommended_budget_v1'), false);
  assert.equal(ctx.store.has('kl8_pick_mode_v1'), false);
  assert.equal(ctx.store.get('other_app'), 'keep');
  assert.equal(ctx.get('totalCount').textContent, 1786);
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.equal(ctx.get('latestDate').textContent, '2026-11-22');
  assert.equal(ctx.get('targetIssue').textContent, '2026-327');
  assert.equal(ctx.get('copyBtn').disabled, false);
  assert.match(ctx.get('latestMeta').textContent, /第 1~6 位平码 \+ 第 7 位特码 23/);
  // 最新开奖：6 个平码带「正1~正6」标签，第 7 位单独放大并标注「特码」
  const balls = ctx.get('latestBalls').innerHTML;
  assert.equal(count(balls, 'ball-label'), 7);
  for (let i = 1; i <= 6; i++) assert.ok(balls.includes(`>正${i}<`), '缺少正' + i + '标注');
  assert.equal(count(balls, '>特码<'), 1);
  assert.match(balls, /ball-label special">特码</);
  assert.match(balls, /ball blue lg">09</);
  assert.match(balls, /ball red lg is-special">23</);
  assert.match(balls, /ball-plus/);
  assert.match(ctx.get('syncStatus').textContent, /特码 23/);
  assert.match(ctx.get('syncStatus').textContent, /1 期前6码无效未参与统计：2022-132/);
  assert.equal(ctx.get('buildTag').textContent, ctx.call('APP_BUILD'));
  // 推荐 7 码与关键指标条
  assert.equal((ctx.get('recommendBalls').innerHTML.match(/class="ball (?:red|blue|green) lg"/g) || []).length, 7);
  assert.equal(count(ctx.get('recommendComposition').innerHTML, 'chip'), 5);
  // 波色均衡 v1：红3+蓝2+绿2，确定性种子可追踪；逐号波色/生肖模块已按需求移除
  const composition = ctx.get('recommendComposition').innerHTML;
  assert.match(composition, /波色均衡 v1/);
  assert.match(composition, /红波/);
  assert.match(composition, /蓝波/);
  assert.match(composition, /绿波/);
  assert.match(composition, /种子/);
  const picks = ctx.get('recommendPicks').innerHTML;
  assert.equal(count(picks, 'chip'), 0);
  assert.doesNotMatch(picks, /遗漏|出现次数/);
  const recommend = ctx.call('recommendation');
  assert.equal(recommend.picks.length, 7);
  assert.equal(new Set(recommend.numbers).size, 7);
  assert.ok(recommend.numbers.every(n => n >= 1 && n <= 49));
  assert.equal(recommend.picks.map(x => x.num).sort((a, b) => a - b).join(','), Array.from(recommend.numbers).slice().sort((a,b)=>a-b).join(','));
  assert.equal(recommend.method, 'wbc-v1');
  assert.equal(recommend.trace.ruleVersion, 'wbc-v1');
  assert.equal(recommend.trace.picked.red.length, 3);
  assert.equal(recommend.trace.picked.blue.length, 2);
  assert.equal(recommend.trace.picked.green.length, 2);
  // 配额落到位：7 个号码里红 3、蓝 2、绿 2
  const waves = recommend.picks.map(x => x.wave);
  assert.equal(waves.filter(w => w === 'red').length, 3);
  assert.equal(waves.filter(w => w === 'blue').length, 2);
  assert.equal(waves.filter(w => w === 'green').length, 2);
  const strip = ctx.get('statStrip').innerHTML;
  assert.match(strip, /有效期开奖/);
  assert.match(strip, /下期目标期/);
  assert.match(strip, /近100期三中三有奖/);
  assert.match(strip, /近100期7码中特/);
});

test('「特码开奖记录」模块已移除：不再有该卡片，但历史命中里的 7 码中特仍在', async () => {
  const ctx = setup(snapshot);
  await flush();
  // 渲染函数与页面上限变量都已删除，页面不会再去写那个卡片
  assert.equal(ctx.call('typeof renderSpecialList'), 'undefined');
  assert.equal(ctx.call('typeof SPECIAL_PAGE'), 'undefined');
  // 特码命中统计仍在：历史命中视图照常给出 7 码中特列与指标
  const body = ctx.get('historyBody').innerHTML;
  assert.ok(count(body, '✓ 7码中特') >= 1, '7码中特记录不应随模块一起消失');
  assert.match(ctx.get('summary').innerHTML, /7码中特 · 命中率/);
  assert.match(ctx.get('historyHead').innerHTML, /7码中特/);
});

test('历史命中默认特码视图：表头、指标卡与逐期徽标', async () => {
  const ctx = setup(snapshot);
  await flush();
  assert.match(ctx.get('historyHead').innerHTML, /7码中特/);
  assert.match(ctx.get('historyHead').innerHTML, /连错期数/);
  assert.match(ctx.get('historyHead').innerHTML, /开奖号码（末位特码）/);
  assert.match(ctx.get('historyNote').innerHTML, /不折算金额/);
  assert.equal(ctx.get('onlyHitLabel').textContent, '仅看命中特码');
  assert.equal(ctx.get('historyScopeTag').textContent, '近100期');
  assert.equal(ctx.get('filterCount').textContent, '100 期');
  const summary = ctx.get('summary').innerHTML;
  assert.match(summary, /7码中特 · 命中率/);
  assert.match(summary, /随机基线 14\.3%/);
  assert.match(summary, /平均间隔/);
  assert.match(summary, /当前连错/);
  assert.match(summary, /同范围三中三（对照）/);
  const body = ctx.get('historyBody').innerHTML;
  assert.equal(count(body, '<tr class="row'), 50);
  assert.ok(count(body, '✓ 7码中特') >= 1, '近100期应至少有 1 期命中特码');
  assert.ok(count(body, 'badge lose') >= 1);
  assert.match(body, /num special (red|blue|green)/);
  assert.equal(ctx.get('historyMore').hidden, false);
  ctx.get('historyMore').events.click();
  assert.equal(count(ctx.get('historyBody').innerHTML, '<tr class="row'), 100);
  assert.equal(ctx.get('historyMore').hidden, true);
  // 年份范围切换
  ctx.call('selectedScope = "2025"; historyLimit = HISTORY_PAGE; renderHistory()');
  assert.equal(ctx.get('historyScopeTag').textContent, '2025年');
  assert.match(ctx.get('filterCount').textContent, /365 期/);
});

test('切换到三中三视图：金额口径不变，且「7码中特」列与卡片常驻', async () => {
  const ctx = setup(snapshot);
  await flush();
  ctx.call('switchView("pick3")');
  const head = ctx.get('historyHead').innerHTML;
  for (const col of ['期号 / 日期', '开奖号码（末位特码）', '主推 7 码', '命中平码', '三中三组数', '7码中特', '模拟奖金']) {
    assert.ok(head.includes(col), '三中三视图缺少列：' + col);
  }
  assert.equal(ctx.get('onlyHitLabel').textContent, '仅看有奖期');
  assert.match(ctx.get('historyNote').innerHTML, /C\(命中平码数, 3\)/);
  const summary = ctx.get('summary').innerHTML;
  assert.match(summary, /有奖期占比/);
  assert.match(summary, /35 组 × 2 元 = 70 元/);
  assert.match(summary, /2 元 × 700 = ¥1,400/);
  assert.match(summary, /模拟盈亏/);
  assert.match(summary, /7码中特 · 常驻记录/);
  assert.match(summary, /切换视图不丢失/);
  // 波色均衡规则也必须在指标卡上给出随机对照，避免被误读成「更准」
  assert.match(summary, /平均每期命中 <b>0\.\d\d\d<\/b> 个平码（随机基线 0\.857）/);
  assert.match(summary, /随机理论 3\.10%/);
  assert.match(summary, /波色均衡 v1/);
  const body = ctx.get('historyBody').innerHTML;
  assert.match(body, /¥(?:0|1,400|5,600|14,000|28,000)/);
  assert.ok(count(body, '✓ 7码中特') >= 1, '三中三视图必须继续显示特码命中');
  assert.ok(body.includes('badge win') || body.includes('badge lose'));
  // 展开明细：同时给出三中三组合与当期特码
  ctx.call('expanded = replay.at(-1).label; renderHistory()');
  const detail = ctx.get('historyBody').innerHTML;
  assert.match(detail, /<tr class="detail"><td colspan="7">/);
  assert.match(detail, /命中组合/);
  assert.match(detail, /当期特码/);
  assert.match(detail, /7码中特：/);
  assert.match(detail, /模拟盈亏 -¥70|模拟盈亏 ¥/);
  // 特码视图的明细同样带三中三信息（switchView 会收起展开行，需重新展开）
  ctx.call('switchView("special"); expanded = replay.at(-1).label; renderHistory()');
  assert.match(ctx.get('historyBody').innerHTML, /<tr class="detail"><td colspan="5">/);
  assert.match(ctx.get('historyBody').innerHTML, /三中三/);
});

test('切换到四中四视图：按 C(k,4) 与 7500 倍核算，口径与期望值写明', async () => {
  const ctx = setup(snapshot);
  await flush();
  ctx.call('switchView("pick4")');
  const head = ctx.get('historyHead').innerHTML;
  for (const col of ['期号 / 日期', '开奖号码（末位特码）', '主推 7 码', '命中平码', '四中四组数', '7码中特', '模拟奖金']) {
    assert.ok(head.includes(col), '四中四视图缺少列：' + col);
  }
  assert.equal(ctx.get('onlyHitLabel').textContent, '仅看有奖期');
  assert.match(ctx.get('historyNote').innerHTML, /C\(命中平码数, 4\)/);
  assert.match(ctx.get('historyNote').innerHTML, /7500 倍（15,000 元，含本金）/);
  const summary = ctx.get('summary').innerHTML;
  assert.match(summary, /四中有奖期占比/);
  assert.match(summary, /随机理论 0\.22%/);
  assert.match(summary, /35 组 × 2 元 = ¥70/);
  assert.match(summary, /2 元 × 7500 = ¥15,000/);
  assert.match(summary, /C\(命中平码数, 4\)/);
  assert.match(summary, /-¥32\.83/);
  assert.match(summary, /若特码也算开奖号/);
  assert.match(summary, /7码中特 · 常驻记录/);
  const body = ctx.get('historyBody').innerHTML;
  assert.ok(count(body, '✓ 7码中特') >= 1, '四中四视图必须继续显示特码命中');
  assert.ok(body.includes('badge win') || body.includes('badge lose'));
  // 「仅看命中」= 四中有奖期：近 100 期理论约 0.22 次命中，先切全部范围验证筛选口径
  ctx.call('selectedScope = "all"; onlyHit = true; renderHistory()');
  const only = ctx.get('historyBody').innerHTML;
  assert.equal(count(only, '>0 组<'), 0, '仅看有奖期不应出现 0 组');
  assert.ok(count(only, '<tr class="row') >= 1);
  // 展开明细给出四中四组数与命中组合
  ctx.call('onlyHit = false; expanded = replay.at(-1).label; renderHistory()');
  const detail = ctx.get('historyBody').innerHTML;
  assert.match(detail, /<tr class="detail"><td colspan="7">/);
  assert.match(detail, /四中四/);
  assert.match(detail, /命中组合/);
  assert.match(detail, /7码中特：/);
});

test('搜索与「仅看命中」筛选：两种视图各自口径', async () => {
  const ctx = setup(snapshot);
  await flush();
  ctx.call('query = "2026-320"; renderHistory()');
  assert.match(ctx.get('filterCount').textContent, /筛出 1 \/ 100 期/);
  assert.match(ctx.get('historyBody').innerHTML, /2026-320/);
  ctx.call('query = ""; onlyHit = true; renderHistory()');
  const specialOnly = ctx.get('historyBody').innerHTML;
  assert.ok(count(specialOnly, '<tr class="row') >= 1);
  assert.equal(count(specialOnly, '未中'), 0, '仅看命中特码不应出现未中');
  ctx.call('switchView("pick3")');
  const pick3Only = ctx.get('historyBody').innerHTML;
  assert.equal(count(pick3Only, '>0 组<'), 0, '仅看有奖期不应出现 0 组');
  ctx.call('onlyHit = false; query = "9999-999"; renderHistory()');
  assert.match(ctx.get('historyBody').innerHTML, /暂无符合条件的记录/);
});

test('一键复制 7 码格式不变', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  await ctx.get('copyBtn').events.click();
  assert.match(ctx.clipboard[0], /^三中三 2026-327期 · 7码复式（35组）：\d{2}、\d{2}、\d{2}、\d{2}、\d{2}、\d{2}、\d{2}$/);
  assert.equal(ctx.get('copyBtn').textContent, '✅ 已复制');
});

test('手动补录开奖：校验、写入本机、刷新页面数据，并可撤销', async () => {
  const ctx = setup(snapshot);
  await flush();
  const setNums = (nums, label) => {
    if (label !== undefined) ctx.get('manualLabel').value = label;
    for (let i = 1; i <= 7; i++) ctx.get('manualNum' + i).value = String(nums[i - 1]);
  };
  assert.equal(ctx.get('manualBalls').innerHTML.split('manual-cell').length - 1, 7);
  assert.match(ctx.get('manualBalls').innerHTML, /第7位特码/);
  assert.equal(ctx.get('manualLabel').value, '2026-327');
  assert.equal(ctx.get('manualDate').value, '2026-11-23');
  assert.equal(ctx.get('manualCount').textContent, '手动记录 0 条');
  assert.equal(ctx.get('manualUndo').disabled, true);

  // 期号不连续
  setNums([3, 11, 22, 35, 41, 48, 7], '2026-329');
  await ctx.get('manualSubmit').events.click();
  assert.match(ctx.get('manualFlash').innerHTML, /必须紧接最新一期 2026-326/);
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.equal(ctx.store.has('three_in_three_sync_v1'), false);
  // 7 个号码重复
  setNums([3, 11, 22, 35, 41, 48, 48], '2026-327');
  await ctx.get('manualSubmit').events.click();
  assert.match(ctx.get('manualFlash').innerHTML, /互不重复/);
  // 特码越界
  setNums([3, 11, 22, 35, 41, 48, 50], '2026-327');
  await ctx.get('manualSubmit').events.click();
  assert.match(ctx.get('manualFlash').innerHTML, /第 7 位号码无效/);
  // 正常写入
  setNums([3, 11, 22, 35, 41, 48, 7], '2026-327');
  await ctx.get('manualSubmit').events.click();
  assert.match(ctx.get('manualFlash').innerHTML, /已保存 2026-327（2026-11-23）：正码 03、11、22、35、41、48 · 特码 07/);
  assert.equal(ctx.get('latestIssue').textContent, '2026-327');
  assert.equal(ctx.get('latestDate').textContent, '2026-11-23');
  assert.match(ctx.get('latestMeta').textContent, /第 7 位特码 07/);
  assert.equal(ctx.get('targetIssue').textContent, '2026-328');
  assert.equal(ctx.get('totalCount').textContent, 1787);
  assert.equal(ctx.get('manualCount').textContent, '手动记录 1 条');
  assert.equal(ctx.get('manualUndo').disabled, false);
  assert.equal(ctx.get('manualLabel').value, '2026-328', '保存后应预填下一期期号');
  assert.equal(ctx.get('manualNum1').value, '', '保存后应清空号码输入');
  // 新的一期进入历史命中（特码记录卡片已移除，改在历史命中里核对）
  assert.match(ctx.get('historyBody').innerHTML, /2026-327/);
  const saved = JSON.parse(ctx.store.get('three_in_three_sync_v1'));
  assert.equal(saved.schema, 2);
  assert.equal(saved.latestId, '2026-327');
  assert.deepEqual(saved.draws.at(-1).numbers, [3, 11, 22, 35, 41, 48]);
  assert.equal(saved.draws.at(-1).special, 7);
  assert.equal(saved.draws.at(-1).manual, true);
  assert.deepEqual(saved.invalid, ['2022-132']);
  assert.match(ctx.get('syncStatus').textContent, /本机手动补录 1 条，最新 2026-327/);
  // 撤销
  await ctx.get('manualUndo').events.click();
  assert.match(ctx.get('manualFlash').innerHTML, /已撤销手动记录 2026-327（特码 07）/);
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.equal(ctx.get('manualCount').textContent, '手动记录 0 条');
  assert.equal(ctx.get('manualUndo').disabled, true);
  assert.equal(JSON.parse(ctx.store.get('three_in_three_sync_v1')).latestId, '2026-326');
});

test('粘贴 7 个号码自动填入，第 7 位落到特码格', async () => {
  const ctx = setup(snapshot);
  await flush();
  ctx.get('manualPaste').value = '09 16 22 36 05 47 + 23';
  ctx.get('manualPaste').events.input({ target: ctx.get('manualPaste') });
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(i => ctx.get('manualNum' + i).value), ['09', '16', '22', '36', '05', '47', '23']);
  assert.equal(ctx.get('manualPaste').value, '');
  assert.match(ctx.get('manualFlash').innerHTML, /特码 23/);
  // 不足 7 个不填入
  ctx.get('manualPaste').value = '19 04 14';
  ctx.get('manualPaste').events.input({ target: ctx.get('manualPaste') });
  assert.equal(ctx.get('manualNum1').value, '09', '不足 7 个时保留已填内容');
  // 期号变化时联动推算日期
  ctx.get('manualLabel').value = '2026-330';
  ctx.get('manualLabel').events.input({ target: ctx.get('manualLabel') });
  assert.equal(ctx.get('manualDate').value, '2026-11-26');
  ctx.get('manualLabel').value = '2026-999';
  ctx.get('manualLabel').events.input({ target: ctx.get('manualLabel') });
  assert.equal(ctx.get('manualDate').value, '');
  assert.equal(ctx.get('manualDate').placeholder, '期号格式无效');
  // 清空输入
  ctx.get('manualClear').events.click();
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(i => ctx.get('manualNum' + i).value), ['', '', '', '', '', '', '']);
  assert.equal(ctx.get('manualLabel').value, '2026-327');
});

test('一键同步：新增期次并带特码，本机旧数据缺失特码时自动回填', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  await ctx.get('syncBtn').events.click();
  assert.equal(ctx.get('latestIssue').textContent, '2026-327');
  assert.match(ctx.get('latestMeta').textContent, /第 7 位特码 07/);
  assert.equal(ctx.get('targetIssue').textContent, '2026-328');
  assert.match(ctx.get('syncStatus').textContent, /新增 1 期/);
  assert.match(ctx.get('syncStatus').textContent, /特码 07/);
  assert.equal(ctx.get('syncBtn').disabled, false);
  const saved = JSON.parse(ctx.store.get('three_in_three_sync_v1'));
  assert.equal(saved.draws.at(-1).numbers.length, 6);
  assert.equal(saved.draws.at(-1).special, 7);
  assert.equal(saved.draws.at(-1).manual, undefined);
});

test('同步冲突或缺口时不修改本机数据、推荐与历史命中', async () => {
  const conflict = { ...snapshot, draws: snapshot.draws.map(d => (d.id === '2026-326' ? { ...d, numbers: [1, 2, 3, 4, 5, 6] } : d)) };
  const ctx = setup(conflict);
  await flush();
  const before = ctx.get('historyBody').innerHTML;
  await ctx.get('syncBtn').events.click();
  assert.match(ctx.get('syncStatus').textContent, /冲突/);
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  // 失败时只记「上次同步 失败」这类元信息，绝不写入新期次（不要整体 diff 存储对象）
  const saved = JSON.parse(ctx.store.get('three_in_three_sync_v1'));
  assert.equal(saved.latestId, '2026-326');
  assert.equal(saved.draws.length, 1786, '无效期 2022-132 不入库，且冲突数据未写入');
  assert.equal(saved.lastSync.text, '失败');
  assert.equal(ctx.get('historyBody').innerHTML, before);
  // 特码冲突同样不写入
  const specialConflict = { ...snapshot, draws: snapshot.draws.map(d => (d.id === '2026-326' ? { ...d, special: 1 } : d)) };
  const ctx2 = setup(specialConflict);
  await flush();
  await ctx2.get('syncBtn').events.click();
  assert.match(ctx2.get('syncStatus').textContent, /特码冲突/);
  assert.equal(ctx2.get('latestIssue').textContent, '2026-326');
  const saved2 = JSON.parse(ctx2.store.get('three_in_three_sync_v1'));
  assert.equal(saved2.latestId, '2026-326');
  assert.equal(saved2.draws.at(-1).special, 23, '本机特码不被冲突来源覆盖');
  assert.equal(saved2.lastSync.text, '失败');
  // 期号缺口
  const gap = { ...snapshot, latestId: '2026-328', draws: [{ ...NEXT, id: '2026-328', periodNum: 328 }, ...snapshot.draws] };
  const ctx3 = setup(gap);
  await flush();
  await ctx3.get('syncBtn').events.click();
  assert.match(ctx3.get('syncStatus').textContent, /缺口/);
  assert.equal(ctx3.get('latestIssue').textContent, '2026-326');
  assert.equal(JSON.parse(ctx3.store.get('three_in_three_sync_v1')).latestId, '2026-326');
});

test('特码缺失的旧数据仍可正常使用，并由同步回填特码', async () => {
  // 模拟改版前的状态：内置快照与本机备份都只有前 6 码，没有特码字段
  const legacyDraws = snapshot.draws.map(({ id, date, numbers }) => ({ id, date, numbers }));
  const legacyBuiltin = { ...snapshot, draws: legacyDraws };
  const ctx = setup(snapshot, legacyBuiltin);
  ctx.store.set('three_in_three_sync_v1', JSON.stringify({ updatedAt: snapshot.updatedAt, latestId: '2026-326', draws: legacyDraws, invalid: ['2022-132'] }));
  await flush();
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.match(ctx.get('syncStatus').textContent, /该期特码未记录/);
  assert.match(ctx.get('latestBalls').innerHTML, /ball ghost lg">--</);
  assert.equal(ctx.get('historyBody').innerHTML.includes('特码未记录'), true);
  // 同步上游（含特码）→ 回填特码，不改动平码
  await ctx.get('syncBtn').events.click();
  assert.match(ctx.get('syncStatus').textContent, /回填特码 1786 期/);
  assert.match(ctx.get('latestMeta').textContent, /第 7 位特码 23/);
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.equal(JSON.parse(ctx.store.get('three_in_three_sync_v1')).draws.at(-1).special, 23);
});

test('本机数据损坏时回退内置数据；本机备份落后时与内置快照合并', async () => {
  const ctx = setup(snapshot);
  ctx.store.set('three_in_three_sync_v1', '{坏掉的 JSON');
  await flush();
  assert.equal(ctx.get('latestIssue').textContent, '2026-326');
  assert.match(ctx.get('syncStatus').textContent, /本机同步数据无效或有冲突，已使用内置数据/);
  const ctx2 = setup(snapshot);
  ctx2.store.set('three_in_three_sync_v1', JSON.stringify({ updatedAt: '', latestId: '2026-300', draws: [{ id: '2026-300', date: '2026-10-27', numbers: [1, 29, 23, 17, 18, 42], special: 5 }] }));
  await flush();
  assert.equal(ctx2.get('latestIssue').textContent, '2026-326', '内置快照更新时应采用内置数据');
  // 落后不再当成错误：以官方（内置快照）为准合并，不弹「数据无效」
  assert.doesNotMatch(ctx2.get('syncStatus').textContent, /本机同步数据无效或有冲突/);
  assert.doesNotMatch(ctx2.get('syncStatus').textContent, /落后于当前记录/);
});

test('同步辅助：期数差、时间格式与状态条四格内容', async () => {
  const ctx = setup(snapshot);
  await flush();
  // 期数差：同期为 0、逐期累加、跨年、倒退与空值都给出确定结果
  assert.equal(ctx.call("countPeriodsBetween('2026-326','2026-326')"), 0);
  assert.equal(ctx.call("countPeriodsBetween('2026-326','2026-328')"), 2);
  assert.equal(ctx.call("countPeriodsBetween('2025-365','2026-002')"), 2, '跨年也应逐期推算');
  assert.equal(ctx.call("countPeriodsBetween('2026-328','2026-326')"), null, '倒退返回 null');
  assert.equal(ctx.call("countPeriodsBetween('','2026-326')"), null);
  // 时间统一按 UTC 展示，坏值不抛错
  assert.equal(ctx.call("fmtStamp('2026-11-22T22:07:15.558Z')"), '2026-11-22 22:07 UTC');
  assert.equal(ctx.call("fmtStamp('')"), '未知时间');
  assert.equal(ctx.call("fmtStamp('不是时间')"), '不是时间');
  // 未检查上游时，状态条不假装知道上游状态
  const strip = ctx.get('syncStrip');
  assert.equal(count(strip.innerHTML, 'stat-cell'), 4);
  assert.match(strip.innerHTML, /本机最新期[\s\S]{0,120}?2026-326[\s\S]{0,80}?2026-11-22 · 特码 23/);
  assert.match(strip.innerHTML, /内置快照[\s\S]{0,120}?2026-326[\s\S]{0,80}?更新于 2026-11-22 22:07 UTC/);
  assert.match(strip.innerHTML, /上游最新期[\s\S]{0,80}?未检查[\s\S]{0,120}?点「检查更新」或「一键同步」/);
  assert.match(strip.innerHTML, /上次同步[\s\S]{0,80}?尚未同步[\s\S]{0,120}?本机数据来自内置快照/);
  assert.ok(!strip.innerHTML.includes('alert'), '无待同步期次时不用告警配色');
  // 上游更新后：第三格转告警色，提示 pill 与高亮按钮由 setSyncHint 控制
  ctx.call("upstream = { label: '2026-328', updatedAt: '2026-11-24T22:00:00.000Z' }; renderSyncStrip(); setSyncHint('上游有 2 期可同步');");
  assert.match(ctx.get('syncStrip').innerHTML, /stat-cell alert/);
  assert.match(ctx.get('syncStrip').innerHTML, /上游最新期[\s\S]{0,80}?2026-328/);
  assert.equal(ctx.get('syncHint').textContent, '上游有 2 期可同步');
  assert.equal(ctx.get('syncHint').hidden, false);
  assert.equal(ctx.get('syncBtn').className, 'btn primary attention');
  ctx.call("setSyncHint('')");
  assert.equal(ctx.get('syncHint').hidden, true);
  assert.equal(ctx.get('syncBtn').className, 'btn primary');
  // 本机超前上游时，第四格改标题，不再显示「上次同步」
  ctx.call("lastSync = { at: '2026-11-24T10:00:00.000Z', text: '新增 1 期' }; upstream = { label: '2026-326', updatedAt: '' }; records.push({ year: 2026, periodNum: 327, label: '2026-327', date: '2026-11-23', numbers: [3, 11, 22, 35, 41, 48], special: 7, manual: true }); renderSyncStrip();");
  const ahead = ctx.get('syncStrip').innerHTML;
  assert.match(ahead, /本机已超前上游[\s\S]{0,80}?新增 1 期/);
  assert.match(ahead, /2026-11-24 10:00 UTC/);
  assert.ok(!ahead.includes('stat-cell alert'), '本机超前不是待同步状态');
});

test('数据落后判断与搜索口径：首屏警示、按期号/日期/号码搜索', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  // staleness()：目标期日期早于今天才算落后
  const s = ctx.call('staleness()');
  assert.equal(s.nextLabel, '2026-327');
  assert.equal(s.nextDate, '2026-11-23');
  assert.equal(typeof s.stale, 'boolean');
  assert.equal(typeof s.days, 'number');
  // 落后时首屏横幅与推荐区提示都要出现（把最新一期改成很久以前，下一期自然是过去的日期）
  ctx.call('records[records.length - 1] = { ...records.at(-1), year: 2025, periodNum: 1, label: "2025-001" }; renderStaleBanner()');
  const stale = ctx.call('staleness()');
  assert.equal(stale.nextLabel, '2025-002');
  assert.equal(stale.stale, true);
  assert.ok(stale.days > 100);
  assert.equal(ctx.get('staleBanner').hidden, false);
  assert.match(ctx.get('staleBanner').innerHTML, /本机数据已落后约 \d+ 天/);
  assert.equal(ctx.get('recommendStale').hidden, false);
  // 没落后时两处都隐藏
  ctx.call('renderStaleBanner()');
  const ctx2 = setup(remoteWithNext);
  await flush();
  if (!ctx2.call('staleness()').stale) {
    assert.equal(ctx2.get('staleBanner').hidden, true);
    assert.equal(ctx2.get('recommendStale').hidden, true);
  }
  // 搜索三种口径各自计数，短查询不再只匹配期号字符串
  const b = ctx2.call('searchBreakdown(replay.slice(-100), "07")');
  assert.ok(b.byNumber >= 1, '搜 07 必须按开奖号码匹配');
  assert.match(b.label, /开出号码 07 共 \d+ 期/);
  const byDate = ctx2.call('searchBreakdown(replay.slice(-100), "11-22")');
  assert.ok(byDate.byDate >= 1, '搜 11-22 必须按日期匹配');
  const byLabel = ctx2.call('searchBreakdown(replay.slice(-100), "2026-320")');
  assert.equal(byLabel.byLabel, 1);
  assert.equal(ctx2.call('searchBreakdown(replay, "").label'), '');
});

test('同步失败按原因分流：网络问题不再提「撤销手动记录」', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  // 网络失败
  ctx.call('reportSyncFailure(new Error("Failed to fetch"))');
  assert.match(ctx.get('syncStatus').textContent, /❌ 同步失败（网络问题）/);
  assert.match(ctx.get('syncStatus').textContent, /页面仍可正常使用内置快照/);
  assert.equal(/撤销上条手动/.test(ctx.get('syncStatus').textContent), false);
  // 数据校验失败才提撤销/修改
  const ctx2 = setup(remoteWithNext);
  await flush();
  ctx2.call('reportSyncFailure(new Error("期号 2026-320 与本地记录冲突，未写入"))');
  assert.match(ctx2.get('syncStatus').textContent, /未更改现有数据/);
  assert.match(ctx2.get('syncStatus').textContent, /撤销上条手动|修改上条手动/);
  // 本机超前上游走 code 分流，不再靠正则匹配中文文案
  const ctx3 = setup(remoteWithNext);
  await flush();
  ctx3.call('const e = new Error("来源数据最新期 2026-326 落后于当前记录 2026-327，未写入"); e.code = "STALE_SOURCE"; reportSyncFailure(e)');
  assert.match(ctx3.get('syncStatus').textContent, /ℹ️ 无需同步：本机最新期 2026-326 已超前上游/);
  assert.equal(/未更改现有数据/.test(ctx3.get('syncStatus').textContent), false);
});

test('跟号账本渲染：未设起点时说明用途，设了起点给出累计与回本缺口', async () => {
  const ctx = setup(remoteWithNext);
  await flush();
  assert.match(ctx.get('ledgerBody').innerHTML, /选一个开始跟号的日期/);
  ctx.call('followSince = "2026-01-01"; renderLedger()');
  const html = ctx.get('ledgerBody').innerHTML;
  assert.match(html, /2026-001 ~ 2026-326/);
  assert.match(html, /累计投入/);
  assert.match(html, /¥22,820/);
  assert.match(html, /同期期望 ¥17,340/);
  // 起点晚于全部数据：说明原因，不留空
  ctx.call('followSince = "2030-01-01"; renderLedger()');
  assert.match(ctx.get('ledgerBody').innerHTML, /该日期之后还没有开奖记录/);
  // followSince 要写进本机载荷
  ctx.call('followSince = "2026-01-01"; persist()');
  assert.equal(JSON.parse(ctx.store.get('three_in_three_sync_v1')).followSince, '2026-01-01');
});
