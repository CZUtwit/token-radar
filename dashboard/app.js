// Token Launch Radar dashboard, radar-7: renders window.RADAR from data.js.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;
  var state = { q: '', cat: '', chain: '', minTvl: 0, verdict: '', tier: '', sort: 'implied', dir: -1, open: null, deposit: '', share: 5, weeks: 0, qAll: '', group: '' };
  function $(id) { return document.getElementById(id); }
  function qa(sel) { return document.querySelectorAll(sel); }
  function on(el, ev, fn) { el.addEventListener(ev, fn); }
  function tbl(head, rows) {
    return '<div class="tablewrap"><table class="evidence"><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function scenarioActive() { return state.deposit !== '' || state.share !== 5 || state.weeks !== 0; }
  function scenarioEconomics(r) {
    if (!scenarioActive()) {
      return { deposit: r.model.deposit_usd, net: r.net_usd, netLow: r.model.net_low_usd, netHour: r.net_hour_usd, netLowHour: r.model.net_low_hour_usd, verdict: r.verdict, fees: r.model.fees_usd, gasSetup: r.model.gas_setup_usd, gasWeekly: r.model.gas_weekly_usd, gasClaim: r.model.gas_claim_usd, opportunity: r.model.opportunity_usd, expectedDrop: r.model.expected_drop_usd, hours: r.model.hours, breakeven: r.breakeven_usd };
    }
    var m = r.model;
    var dep = state.deposit !== '' ? Number(state.deposit) : m.deposit_usd;
    var share = state.share / 100;
    var weeks = state.weeks !== 0 ? state.weeks : m.hold_days / 7;
    var hold = weeks * 7;
    var gasSetup = dep >= 150 ? R.model.gas_large : R.model.gas_small;
    var gasWeekly = R.model.gas_weekly * Math.ceil(hold / 7);
    var gasClaim = R.model.gas_claim;
    var fees = gasSetup + gasWeekly + gasClaim;
    var opportunity = dep * R.model.opportunity_apy * (hold / 365);
    var capShare = Math.min(dep, R.model.plan_cap_usd) / R.model.plan_cap_usd;
    var expectedDrop = (r.if_launches_usd * share * capShare / m.farmers) * r.odds;
    var net = expectedDrop - fees - opportunity;
    var netLow = expectedDrop * (r.band_low_usd / r.if_launches_usd) - fees - opportunity;
    var hours = 0.5 + weeks * (10 / 60) + 0.2;
    var verdict = netLow > 0 && net / hours >= R.model.hourly_bar_usd ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
    var breakeven = capShare > 0 ? (fees + opportunity) * m.farmers / (share * capShare * r.odds) : Infinity;
    return { deposit: dep, net: net, netLow: netLow, netHour: net / hours, netLowHour: netLow / hours, verdict: verdict, fees: fees, gasSetup: gasSetup, gasWeekly: gasWeekly, gasClaim: gasClaim, opportunity: opportunity, expectedDrop: expectedDrop, hours: hours, breakeven: breakeven };
  }
  function scenarioCounts() {
    var c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    R.rows.forEach(function (r) { c[scenarioEconomics(r).verdict]++; });
    return c;
  }
  function money(n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    return a >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : a >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : a >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n);
  }
  function moneyFull(n) {
    return n === null || n === undefined ? '—' : '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function signedMoney(n) {
    return n === null || n === undefined ? '—' : (n < 0 ? '−$' : '$') + Math.abs(n).toFixed(0);
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return '<span class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days === null || days === undefined) return '—';
    return days < 30 ? days + 'd' : days < 365 ? Math.floor(days / 30) + 'mo' : (days / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function checksumOf(text) {
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function fittedRow() {
    var rows = R.value.ablation;
    for (var i = rows.length - 1; i >= 0; i--) if (rows[i].verdict === 'kept') return rows[i];
    return rows[1];
  }
  function keptCount(ablation) {
    return ablation.filter(function (a) { return a.verdict === 'kept'; }).length;
  }
  function renderKpis() {
    var fit = fittedRow();
    var flat = R.value.ablation[0];
    var vKept = keptCount(R.value.ablation);
    var oKept = keptCount(R.odds.ablation);
    var counts = scenarioCounts();
    var bestFarm = null;
    R.rows.forEach(function (r) { if (r.verdict === 'FARM' && (bestFarm === null || r.net_hour_usd > bestFarm.net_hour_usd)) bestFarm = r; });
    var cards = [
      { tag: 'Value · held-out', fn: 'fitValueModel()', b: '×' + fit.loo_miss, s: 'leave-one-out miss · ' + (R.value.within_3x * 100).toFixed(1) + '% priced within 3x (flat ' + (R.value.flat_within_3x * 100).toFixed(1) + '%) · flat ×' + flat.loo_miss },
      { tag: 'Value · walk-forward', fn: 'fitValueModel()', b: '×' + fit.wf_miss, s: 'walk-forward miss · flat ×' + flat.wf_miss },
      { tag: 'Odds · Brier + AUC', fn: 'fitOddsModel()', b: R.odds.brier.toFixed(3) + ' vs ' + R.odds.base_brier.toFixed(3), s: 'Brier vs base rate · ten-fold ' + R.odds.kfold_brier.toFixed(3) + ' · walk-forward ' + R.odds.wf_brier.toFixed(3) + ' vs ' + R.odds.wf_base_brier.toFixed(3) + ' · AUC ' + R.odds.kfold_auc.toFixed(2) + ' / ' + R.odds.wf_auc.toFixed(2) + ' · age and a token: ' + (R.odds.age_young_rate * 100).toFixed(0) + '% under a year → ' + (R.odds.age_old_rate * 100).toFixed(0) + '% at 3+ years' },
      { tag: 'Terms · survived', fn: 'fitValueModel() · fitOddsModel()', b: vKept + ' of ' + (R.value.ablation.length - 2) + ' · ' + oKept + ' of ' + (R.odds.ablation.length - 2), s: 'terms surviving both held-out tests, value · odds — placebos rejected in both' },
      { tag: 'Farm · costed', fn: 'buildBoard()', b: counts.FARM + ' of ' + R.board_size, s: 'worth farming at the $' + R.model.plan_cap_usd.toLocaleString('en-US') + ' plan cap: pays at the low end and $' + R.model.hourly_bar_usd + '/h at the point estimate · ' + counts.MARGINAL + ' marginal, ' + counts.SKIP + ' skip' + (scenarioActive() ? ' · your scenario' : '') },
      { tag: 'Watchlist · covered', fn: 'buildBoard()', b: R.watchlist_size + ' / ' + R.watchlist_size, s: 'watchlist ranked · plus ' + R.early_size + ' early and ' + R.above_floor_off_list + ' off-list' },
    ];
    $('kpis').innerHTML = cards.map(function (c) {
      return '<div class="kpi"><span class="tag">' + esc(c.tag) + ' <code>' + esc(c.fn) + '</code></span><b>' + esc(c.b) + '</b><span>' + esc(c.s) + '</span></div>';
    }).join('');
    var co = R.value.coefficients;
    var se = R.value.coefficient_se || [];
    var withSe = function (i) { return co[i].toFixed(2) + (se[i] !== undefined ? ' ±' + se[i].toFixed(2) : ''); };
    $('formula').textContent = 'Implied value = fitted launch value × token odds.  log10(market cap) = ' + withSe(0) + ' + ' + withSe(1) + ' × log10(TVL)' +
      (co.length > 2 ? ' + ' + withSe(2) + ' × growth' : '') +
      (co.length > 3 ? ' + ' + withSe(3) + ' × ' + R.value.terms[3] : '') +
      ' — fitted on ' + R.value.comps + ' traded comparables (± bootstrap s.e., 200 refits), tested leave-one-out, ten-fold and walk-forward. Odds from a logistic fit on ' + R.odds.peers + ' peers.' +
      (bestFarm ? ' Best farm at the plan cap: ' + bestFarm.name + ' at $' + bestFarm.net_hour_usd.toFixed(2) + '/h net of fees.' : '');
  }

  var LEDGER_COLORS = ['#f2b544', '#e07f2e', '#c96a3b', '#3fb68b', '#2e8b6f', '#6ea8fe', '#5b7fc4', '#98a2b3', '#6b7686'];
  function renderLedger() {
    var total = R.ledger.reduce(function (s, g) { return s + g.count; }, 0);
    var bar = R.ledger.map(function (g, i) {
      return '<i style="width:' + (total ? g.count / total * 100 : 0).toFixed(2) + '%;background:' + LEDGER_COLORS[i % LEDGER_COLORS.length] + '" title="' + esc(g.label) + ' ' + g.count + '"></i>';
    }).join('');
    var legend = R.ledger.map(function (g, i) {
      return '<span class="lg"><i style="background:' + LEDGER_COLORS[i % LEDGER_COLORS.length] + '"></i>' + esc(g.label) + ' <b>' + g.count + '</b></span>';
    }).join('');
    $('ledger').innerHTML =
      '<div class="ledger-head"><span>Protocol accounting</span><span class="muted">all ' + total + ' snapshot protocols, one group each: ' +
      R.board_size + ' ranked pre-token, ' + (total - R.board_size) + ' set aside or trading</span></div>' +
      '<div class="ledger-bar">' + bar + '</div><div class="ledger-legend">' + legend + '</div>' + setAsideBox();
  }
  function setAsideBox() {
    var out = R.setaside.filter(function (s) { return s.group.indexOf('out-') === 0; });
    var traded = R.setaside.filter(function (s) { return s.group === 'priced-comp' || s.group === 'token-no-cap'; });
    var names = out.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; }).slice(0, 5)
      .map(function (s) { return esc(s.name) + ' (' + money(s.tvl_usd) + ')'; }).join(' · ');
    return '<div class="setasides">' +
      '<div class="setaside out"><b>Never ranked: ' + out.length + ' set aside by rule.</b> ' + names +
      ' — bridges, liquid staking, exchanges, wrapped/versioned products. Ranking these as pre-token is not a working radar; All-758 names every one.</div>' +
      '<div class="setaside priced"><b>Already trading: ' + traded.length + ' protocols record a token.</b> The cleanest ' + R.value.comps +
      ' of them price this board — the value model\'s comparables, never its rows.</div></div>';
  }
  function renderIntegrity() {
    var rows = R.rows;
    var ordered = rows.every(function (r, i) { return i === 0 || (r.rank === rows[i - 1].rank + 1 && r.implied_value_usd <= rows[i - 1].implied_value_usd); });
    var sum = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var wl = rows.filter(function (r) { return r.on_watchlist; }).length;
    var ledgerTotal = R.ledger.reduce(function (s, g) { return s + g.count; }, 0);
    var sum2 = checksumOf(JSON.stringify(rows.map(function (r) { return [r.slug, r.rank, r.implied_value_usd]; })));
    var ctrl = R.value.ablation.filter(function (a) { return a.verdict === 'control'; })[0];
    var fitRow = fittedRow();
    var plansOk = rows.every(function (r) { return r.farm_steps && r.farm_steps.length === 9; });
    var checks = [
      rows.length + ' of ' + R.board_size + ' rows recomputed here',
      ordered ? 'ranks 1–' + rows.length + ' in order, values never rise' : 'rank order broken',
      sum === R.total_implied_usd ? 'totals equal: ' + moneyFull(sum) : 'total mismatch',
      wl === R.watchlist_size ? 'watchlist ' + wl + ' of ' + R.watchlist_size + ' ranked' : 'watchlist ' + wl + ' of ' + R.watchlist_size,
      ledgerTotal === rows.length + R.setaside.length ? 'ledger ' + ledgerTotal + ' of ' + ledgerTotal + ' protocols' : 'ledger mismatch',
      sum2 === R.checksum ? 'checksum ' + sum2 + ' = main.ts' : 'checksum mismatch',
      ctrl && ctrl.loo_miss > fitRow.loo_miss ? 'placebo rejected: shuffled growth ×' + ctrl.loo_miss.toFixed(2) + ' vs fitted ×' + fitRow.loo_miss : 'placebo not rejected',
      plansOk ? 'farm plans: ' + rows.length + ' of ' + rows.length + ' rows, 9 steps each' : 'a farm plan is short',
    ];
    var passed = checks.filter(function (c) { return !/mismatch|broken|not rejected|short/.test(c); }).length;
    $('integrity').innerHTML = '<span class="chkhead">' + passed + '/' + checks.length + ' self-checks pass — recomputed in your browser; <code>boardIssue()</code> gates the same facts at build time</span>' +
      checks.map(function (c) { return '<span class="chk">✓ ' + esc(c) + '</span>'; }).join('');
  }
  function renderEvidence() {
    var v = R.value;
    var o = R.odds;
    var badge = function (verdict) {
      return verdict === 'kept' ? '<span class="badge kept">kept</span>'
        : verdict === 'not kept' ? '<span class="badge dropped">not kept</span>'
        : verdict === 'control' ? '<span class="badge control">rejected</span>'
        : '<span class="badge base">baseline</span>';
    };
    var vRows = v.ablation.map(function (a) {
      return '<tr><td>' + esc(a.term) + '</td><td class="num">×' + a.loo_miss.toFixed(2) + '</td><td class="num">×' + a.wf_miss.toFixed(2) + '</td><td>' + badge(a.verdict) + '</td></tr>';
    }).join('');
    var oRows = o.ablation.map(function (a) {
      return '<tr><td>' + esc(a.term) + '</td><td class="num">' + a.kfold_brier.toFixed(3) + ' / ' + a.kfold_auc.toFixed(2) + '</td><td class="num">' + a.wf_brier.toFixed(3) + ' / ' + a.wf_auc.toFixed(2) + '</td><td>' + badge(a.verdict) + '</td></tr>';
    }).join('');
    var fit = fittedRow();
    var html =
      '<div class="evidence-wrap"><div class="evidence-main">' +
      '<div class="evidence-grid">' +
      '<div class="evidence-panel"><h3>Value model · terms added in order <code>fitValueModel()</code></h3><p class="evsub">Median miss on ' + v.comps + ' traded comparables — a term survives only if it lowers both folds.</p>' +
      '<table class="evidence"><thead><tr><th>Term</th><th class="num">LOO</th><th class="num">Walk-fwd</th><th></th></tr></thead><tbody>' + vRows + '</tbody></table>' +
      '<p class="evnote">The size curve is the signal; growth earns its place, age and chains do not — they price the odds. The placebo must not help, and does not. The Huber fit was tested on the same folds and lost.</p></div>' +
      '<div class="evidence-panel"><h3>Token odds · Brier / AUC <code>fitOddsModel()</code></h3><p class="evsub">' + o.peers + ' peers; ' + o.with_token + ' record a token. Lower Brier, higher AUC are better.</p>' +
      '<table class="evidence"><thead><tr><th>Term</th><th class="num">10-fold</th><th class="num">Walk-fwd</th><th></th></tr></thead><tbody>' + oRows + '</tbody></table>' +
      '<p class="evnote">Age and the category rate carry the odds: ' + (o.age_young_rate * 100).toFixed(0) + '% of peers under a year record a token, ' + (o.age_old_rate * 100).toFixed(0) + '% at 3+ years. A shrunk category offset was tested and did not survive.</p></div>' +
      '<div class="evidence-panel"><h3>Range honesty · do the bands say what they claim?</h3>' +
      '<table class="evidence"><thead><tr><th>Band</th><th class="num">Stated</th><th class="num">LOO</th><th class="num">Walk-fwd</th></tr></thead><tbody>' +
      '<tr><td>P25–P75</td><td class="num">50%</td><td class="num">' + (v.honesty_p25_p75 * 100).toFixed(0) + '%</td><td class="num">' + (v.honesty_wf_p25_p75 * 100).toFixed(0) + '%</td></tr>' +
      '<tr><td>P10–P90</td><td class="num">80%</td><td class="num">' + (v.honesty_p10_p90 * 100).toFixed(0) + '%</td><td class="num">' + (v.honesty_wf_p10_p90 * 100).toFixed(0) + '%</td></tr>' +
      '<tr><td>Within 3x of the real cap</td><td class="num">—</td><td class="num">' + (v.within_3x * 100).toFixed(1) + '%</td><td class="num">flat ' + (v.flat_within_3x * 100).toFixed(1) + '%</td></tr>' +
      '</tbody></table>' +
      '<p class="evnote">Honest but wide: ×' + fit.loo_miss + ' is what the snapshot supports, so every row shows its range and a bootstrap rank range (200 joint refits).</p></div>' +
      '<div class="evidence-panel"><h3>Blind test · predicted vs real market cap <code>fitValueModel()</code></h3><p class="evsub">Each dot: one comparable priced by a model that never saw it. The diagonal is exact; the spread is the ×' + fit.loo_miss + ' miss.</p>' + blindScatter(v.blind_points || []) + '</div>' +
      '</div>' +
      '<div class="verify"><h3>Verify this radar in 60 seconds</h3><ol>' +
      '<li><b>Coverage.</b> The strip above recomputes in your browser: ' + R.board_size + ' rows, watchlist ' + R.watchlist_size + '/' + R.watchlist_size + ', ledger 758/758, checksum ' + R.checksum + '.</li>' +
      '<li><b>Value.</b> Every coefficient is fitted on the snapshot\'s own figures, no hardcoded names: <code>fitValueModel</code> and <code>fitOddsModel</code> read the snapshot only, so a rerun ranks protocols that do not exist yet.</li>' +
      '<li><b>Farm plans.</b> Any row: nine costed steps, gas split setup/weekly/claim, carry ' + (R.model.opportunity_apy * 100).toFixed(0) + '%/yr, the $' + R.model.hourly_bar_usd + '/h bar with the low end positive.</li>' +
      '<li><b>The page.</b> Sort, filter, drag the scenario sliders, or export the visible rows.</li>' +
      '</ol></div></div>' + coverRail() + '</div>';
    $('evidence').innerHTML = html;
  }
  function blindScatter(points) {
    if (!points.length) return '';
    var lo = 4, hi = 11, W = 300, H = 190, pad = 26;
    var x = function (v) { return pad + (v - lo) / (hi - lo) * (W - pad - 6); };
    var y = function (v) { return H - 18 - (v - lo) / (hi - lo) * (H - 30); };
    var dots = points.map(function (p) {
      return '<circle cx="' + x(p[0]).toFixed(1) + '" cy="' + y(p[1]).toFixed(1) + '" r="2.2" fill="#f2b544" fill-opacity="0.75"/>';
    }).join('');
    var ticks = [5, 7, 9].map(function (t) {
      return '<text x="' + x(t).toFixed(1) + '" y="' + (H - 4) + '" class="sct">$10^' + t + '</text>' +
        '<text x="2" y="' + (y(t) + 3).toFixed(1) + '" class="sct">' + t + '</text>';
    }).join('');
    return '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Blind predicted versus real market cap">' +
      '<line x1="' + x(lo) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi) + '" stroke="#6ea8fe" stroke-dasharray="4 3"/>' +
      '<line x1="' + x(lo) + '" y1="' + y(lo + 0.477) + '" x2="' + x(hi - 0.477) + '" y2="' + y(hi) + '" stroke="#3a4356"/>' +
      '<line x1="' + x(lo + 0.477) + '" y1="' + y(lo) + '" x2="' + x(hi) + '" y2="' + y(hi - 0.477) + '" stroke="#3a4356"/>' +
      dots + ticks +
      '<text x="' + (W - 118) + '" y="12" class="sct">within 3x band</text></svg>' +
      '<p class="evnote">' + points.length + ' blind prices, log–log. On the dashed line = exact; grey lines bound 3x.</p>';
  }
  function coverRail() {
    var best = null;
    R.rows.forEach(function (r) { if (r.verdict === 'FARM' && (best === null || r.net_hour_usd > best.net_hour_usd)) best = r; });
    if (!best) return '';
    var m = best.model;
    var steps = best.farm_steps.slice(0, 4).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    return '<aside class="rail"><h3>Top farm, opened up <code>buildBoard()</code></h3>' +
      '<p class="railname">#' + best.rank + ' ' + esc(best.name) + ' ' + verdictPill(best.verdict) + '<br><span class="muted">rank range ' + best.rank_low + '–' + best.rank_high + ' · ' + esc(best.category || '') + '</span></p>' +
      '<table class="evidence"><tbody>' +
      '<tr><td>TVL</td><td class="num">' + moneyFull(best.tvl_usd) + '</td></tr>' +
      '<tr><td>× size curve &amp; growth → if it launches</td><td class="num">' + moneyFull(best.if_launches_usd) + '</td></tr>' +
      '<tr><td>× token odds ' + (best.odds * 100).toFixed(0) + '%</td><td class="num">' + moneyFull(best.implied_value_usd) + '</td></tr>' +
      '<tr><td>Band P25–P75</td><td class="num">' + money(best.band_low_usd) + ' – ' + money(best.band_high_usd) + '</td></tr>' +
      '<tr><td>Expected drop at plan cap</td><td class="num">' + moneyFull(Math.round(m.expected_drop_usd)) + '</td></tr>' +
      '<tr><td>Fees + carry</td><td class="num">−' + moneyFull(Math.round(m.fees_usd + m.opportunity_usd)) + '</td></tr>' +
      '<tr><td>Net / hour</td><td class="num">$' + best.net_hour_usd.toFixed(2) + '/h</td></tr>' +
      '</tbody></table>' +
      '<p class="evnote">Breaks even above ' + moneyFull(best.breakeven_usd) + ' — fitted value ' + moneyFull(best.if_launches_usd) + '. Plan, first steps:</p>' +
      '<ol class="railsteps">' + steps + '</ol>' +
      '<p class="evnote">All ' + best.farm_steps.length + ' steps, costs and exit triggers: its detail row below.</p></aside>';
  }
  function renderMethod() {
    var v = R.value;
    var o = R.odds;
    var verdictBadge = function (verdict) {
      return verdict === 'kept' ? '<span class="badge kept">kept</span>'
        : verdict === 'not kept' ? '<span class="badge dropped">not kept</span>'
        : verdict === 'control' ? '<span class="badge control">control</span>'
        : '<span class="badge base">baseline</span>';
    };
    var vRows = v.ablation.map(function (a) {
      return '<tr><td>' + esc(a.term) + '</td><td class="num">×' + a.loo_miss.toFixed(2) + '</td><td class="num">×' + a.kfold_miss.toFixed(2) + '</td><td class="num">×' + a.wf_miss.toFixed(2) + '</td><td>' + verdictBadge(a.verdict) + '</td></tr>';
    }).join('');
    var oRows = o.ablation.map(function (a) {
      return '<tr><td>' + esc(a.term) + '</td><td class="num">' + a.brier.toFixed(3) + '</td><td class="num">' + a.kfold_brier.toFixed(3) + ' / ' + a.kfold_auc.toFixed(2) + '</td><td class="num">' + a.wf_brier.toFixed(3) + ' / ' + a.wf_auc.toFixed(2) + '</td><td>' + verdictBadge(a.verdict) + '</td></tr>';
    }).join('');
    var bandRows = v.band_by_category.map(function (b) {
      return '<tr><td>' + esc(b.category) + '</td><td class="num">' + b.n + '</td><td class="num">×' + b.p25.toFixed(2) + '</td><td class="num">×' + b.p75.toFixed(2) + '</td></tr>';
    }).join('');
    $('method').innerHTML =
      '<h2>How the model works</h2>' +
      '<p>The board ranks <strong>' + R.board_size + '</strong> pre-token protocols from a sealed DefiLlama snapshot. Pre-token: no market cap, no CoinGecko id, no symbol. Wrapped, staked, bridged, exchanges and versioned pools are left out. Four questions decide the ranking: watchlist covered? value fitted from the record? tested on unseen rows? every farm plan costed?</p>' +
      '<h3>The formula</h3><pre>implied value = fitted launch value × token odds\n\nlog10(market cap) = ' + v.coefficients.map(function (c, i) { return c.toFixed(2) + ' ±' + (v.coefficient_se[i] || 0).toFixed(2); }).join('  ') + '\n  terms, in order: ' + v.terms.join(', ') + '\n  fitted on ' + v.comps + ' traded comparables (residual sd ' + v.residual_sd_log10 + ' in log10; ± bootstrap s.e., 200 refits)\n\ntoken odds = logistic(log TVL, log age, category token rate, growth)\n  fitted on ' + o.peers + ' peers, ' + o.with_token + ' of which record a token\n  weights (standardized): ' + o.weights.map(function (w, i) { return w.toFixed(2) + ' ±' + (o.weight_se[i] || 0).toFixed(2); }).join(', ') + '</pre>' +
      '<p>Every coefficient is fitted on this snapshot and tested held-out. A term enters only when it lowers the combined held-out error ≥1% without raising either test >2%. The tables show every term tried, failed ones included.</p>' +
      '<h3>Value model — out-of-sample evidence</h3>' +
      '<p>Median miss: prediction vs real cap, as a multiple. Leave-one-out holds one comparable out; ten-fold refits on nine tenths; walk-forward fits earlier listings, prices later ones.</p>' +
      tbl('<th>Term, added in order</th><th class="num">Leave-one-out</th><th class="num">Ten-fold</th><th class="num">Walk-forward</th><th>Verdict</th>', vRows) +
      '<p>Age, chains, the category effect and the Huber fit all failed — each worsened a held-out test. The placebo failed too: the tests tell signal from noise. Within 3x leave-one-out: ' + (v.within_3x * 100).toFixed(1) + '% (' + (v.within_2x * 100).toFixed(1) + '% within 2x), against ' + (v.flat_within_3x * 100).toFixed(1) + '% for the flat multiple.</p>' +
      '<h3>The band — priced per category</h3>' +
      '<p>Each row\'s P25–P75 band: its category\'s leave-one-out residuals, shrunk toward the global band (weight n/(n+3)). ' + (v.honesty_cat_band * 100).toFixed(0) + '% of real caps land inside their category band (50% stated), ' + (v.honesty_p25_p75 * 100).toFixed(0) + '% for the global band. Walk-forward: P25–P75 holds ' + (v.honesty_wf_p25_p75 * 100).toFixed(0) + '%, P10–P90 ' + (v.honesty_wf_p10_p90 * 100).toFixed(0) + '% (80% stated).</p>' +
      tbl('<th>Category</th><th class="num">Comparables</th><th class="num">P25 factor</th><th class="num">P75 factor</th>', bandRows) +
      '<p>Each row\'s rank range is a bootstrap: 200 joint refits on resampled comparables and peers, every row repriced and reranked; the range is the 10th–90th percentile.</p>' +
      '<h3>Token odds — Brier score and AUC</h3>' +
      tbl('<th>Term, added in order</th><th class="num">Brier</th><th class="num">Ten-fold Brier / AUC</th><th class="num">Walk-forward Brier / AUC</th><th>Verdict</th>', oRows) +
      '<p>Base rate alone: ' + o.base_brier.toFixed(3) + '. Fitted: ' + o.brier.toFixed(3) + ' in-sample, ' + o.kfold_brier.toFixed(3) + ' ten-fold, ' + o.wf_brier.toFixed(3) + ' walk-forward (base ' + o.wf_base_brier.toFixed(3) + '). AUC ' + o.kfold_auc.toFixed(2) + ' / ' + o.wf_auc.toFixed(2) + ' vs 0.50. Age and the category rate carry the signal: ' + (o.age_young_rate * 100).toFixed(0) + '% of peers under a year record a token, ' + (o.age_old_rate * 100).toFixed(0) + '% at 3+ years. A shrunk category offset was tested and did not survive.</p>' +
      '<p>Calibration, newer half: ' + (o.calibration_test_rate * 100).toFixed(1) + '% of ' + o.calibration_test_n + ' later listings record a token vs mean predicted ' + (o.calibration_mean_pred * 100).toFixed(1) + '%. Listings sped up, so the older-half model under-calls — these odds are conservative for young protocols.</p>' +
      '<p>Nested check: selection on the older half alone scored ' + o.nested_rule_brier.toFixed(3) + ' on the newer half, vs ' + o.nested_all_brier.toFixed(3) + ' fitting every term and ' + o.nested_base_brier.toFixed(3) + ' base rate.</p>' +
      '<h3>Farm economics — the stated assumptions</h3>' +
      '<ul><li>Farmers share ' + (R.model.drop_share * 100).toFixed(0) + '% of the launch value.</li>' +
      '<li>A full position is the $' + R.model.plan_cap_usd.toLocaleString('en-US') + ' plan cap. Farmer count = TVL ÷ cap, at least ' + R.model.min_farmers.toLocaleString('en-US') + ' wallets; the drop is pro-rata to the deposit up to the cap.</li>' +
      '<li>Gas for setup, weekly actions and the claim (split out in the detail view), plus ' + (R.model.opportunity_apy * 100).toFixed(0) + '% annual opportunity cost.</li>' +
      '<li>FARM: net positive at the band\'s low end <em>and</em> ≥$' + R.model.hourly_bar_usd + '/h at the point estimate; MARGINAL: pays at the point estimate; SKIP: does not pay. Scenario controls re-price every verdict live.</li></ul>' +
      '<h3>About this radar</h3>' +
      '<p>Static, no network: renders from <code>data.js</code>, written by the same program as <code>board.json</code>. Covers all ' + R.watchlist_size + ' watchlist protocols plus every rankable pre-token protocol. Snapshot frozen at ' + R.as_of + '.</p>';
  }
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (state.verdict && scenarioEconomics(r).verdict !== state.verdict) return false;
      if (state.tier === 'watch' && !r.on_watchlist) return false;
      if (state.tier === 'early' && (r.on_watchlist || r.tvl_usd >= R.floor_usd)) return false;
      if (state.tier === 'offlist' && (r.on_watchlist || r.tvl_usd < R.floor_usd)) return false;
      return true;
    });
    var verdictRank = { FARM: 0, MARGINAL: 1, SKIP: 2 };
    var sortVal = {
      tvl: function (r) { return r.tvl_usd; },
      growth: function (r) { return r.change_7d === null ? -1e9 : r.change_7d; },
      age: function (r) { return r.age_days === null ? -1 : r.age_days; },
      odds: function (r) { return r.odds; },
      launches: function (r) { return r.if_launches_usd; },
      verdict: function (r) { return verdictRank[scenarioEconomics(r).verdict]; },
      net: function (r) { return scenarioEconomics(r).netHour; },
      rank: function (r) { return r.rank; },
      implied: function (r) { return r.implied_value_usd; },
    };
    rows.sort(function (a, b) {
      if (state.sort === 'name') return state.dir * (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      var f = sortVal[state.sort] || sortVal.implied;
      return state.dir * (f(a) - f(b));
    });
    return rows;
  }
  function verdictPill(v) {
    return '<span class="verdict ' + (v === 'FARM' ? 'farm' : v === 'MARGINAL' ? 'marg' : 'skip') + '">' + v + '</span>';
  }
  function renderBoard() {
    var rows = visibleRows();
    var max = R.rows.length ? R.rows[0].implied_value_usd : 1;
    var td = function (inner, cls) { return '<td class="num' + (cls ? ' ' + cls : '') + '">' + inner + '</td>'; };
    var html = rows.map(function (r) {
      var se = scenarioEconomics(r);
      var netCls = se.net >= 0 ? 'up' : 'down';
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.open === r.slug ? ' class="open"' : '') + '>' +
        '<td class="rank">' + r.rank + '<br><span class="rankrange">' + r.rank_low + '–' + r.rank_high + '</span></td>' +
        '<td><span class="pname">' + esc(r.name) + (r.on_watchlist ? '<span class="wl">Watchlist</span>' : '') + '</span><br><span class="cat">' + esc(r.category || '—') + '</span></td>' +
        td(money(r.tvl_usd)) + td(pct(r.change_7d)) + td(ageText(r.age_days)) +
        td('<span class="odds">' + Math.round(r.odds * 100) + '%</span><div class="bar"><i class="oddsbar" style="width:' + Math.max(2, Math.round(r.odds * 100)) + '%"></i></div>') +
        td(money(r.if_launches_usd)) +
        td('<span class="imp">' + money(r.implied_value_usd) + '</span><br><span class="band">' + money(r.band_low_usd) + '–' + money(r.band_high_usd) + '</span><div class="bar"><i style="width:' + Math.max(2, Math.round(r.implied_value_usd / max * 100)) + '%"></i></div>') +
        td(verdictPill(se.verdict) + '<br><span class="' + netCls + '">' + signedMoney(se.net) + ' net</span>') +
        td(signedMoney(se.netHour) + '/h', netCls) +
        '</tr>';
    }).join('');
    $('rows').innerHTML = html || '<tr><td colspan="10" class="cat">No protocol matches these filters.</td></tr>';
    var counts = scenarioCounts();
    $('count').textContent = 'Showing ' + rows.length + ' of ' + R.rows.length + ' pre-token protocols · ' + R.as_of + ' · ' + R.model_version +
      ' · ' + counts.FARM + ' farm / ' + counts.MARGINAL + ' marginal / ' + counts.SKIP + ' skip' + (scenarioActive() ? ' · your scenario' : '');
  }
  function renderDetail() {
    var box = $('detail');
    if (!state.open) { box.innerHTML = ''; return; }
    var r = R.rows.filter(function (x) { return x.slug === state.open; })[0];
    if (!r) { box.innerHTML = ''; return; }
    var m = r.model;
    var se = scenarioEconomics(r);
    var steps = r.farm_steps.map(function (s) {
      var parts = s.split(' Cost: ');
      var rest = parts.length > 1 ? 'Cost: ' + parts.slice(1).join(' Cost: ') : '';
      return '<li>' + esc(parts[0]) + (rest ? '<br><span class="ct">' + esc(rest) + '</span>' : '') + '</li>';
    }).join('');
    var tier = r.on_watchlist ? 'on the watchlist' : r.tvl_usd >= R.floor_usd ? 'above the floor, off the list' : 'early, below the floor';
    var anchors = r.anchors.map(function (a) {
      return '<tr><td>' + esc(a.name) + (a.same_category ? ' <span class="samecat">same category</span>' : '') + '</td><td class="num">' + money(a.tvl_usd) + '</td><td class="num">' + money(a.mcap_usd) + '</td><td class="num">' + a.mcap_tvl + '×</td></tr>';
    }).join('');
    var tiers = r.tiers.map(function (t) {
      var cls = t.net_usd >= 0 ? 'up' : 'down';
      return '<tr><td class="num">$' + t.deposit_usd.toLocaleString('en-US') + '</td><td class="num ' + cls + '">' + signedMoney(t.net_usd) + '</td><td class="num ' + cls + '">' + signedMoney(t.net_hour_usd) + '/h</td><td>' + verdictPill(t.verdict) + '</td></tr>';
    }).join('');
    var mathRows = function (pairs) {
      return pairs.map(function (p) {
        return '<div' + (p[2] ? ' class="total"' : '') + '><span>' + p[0] + '</span><span>' + p[1] + '</span></div>';
      }).join('');
    };
    var sharePct = scenarioActive() ? state.share : R.model.drop_share * 100;
    box.innerHTML =
      '<div class="detail">' +
      '<button class="close" id="d-close">Close ✕</button>' +
      '<h2>#' + r.rank + ' <span class="rankrange-lg">bootstrap rank range ' + r.rank_low + '–' + r.rank_high + '</span> ' + esc(r.name) + ' ' + verdictPill(se.verdict) + '</h2>' +
      '<p class="meta">' + esc(r.category || 'Uncategorized') + ' · ' + esc(r.chains.join(', ') || '—') +
      ' · TVL ' + moneyFull(r.tvl_usd) + ' · 7d ' + (r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') +
      ' · no token for ' + ageText(r.age_days) + ' · ' + tier + '</p>' +
      '<div class="grid"><div><h3>Implied value — the arithmetic</h3><div class="math">' +
      mathRows([
        ['Fitted log market cap', m.fitted_log_mcap],
        ['If it launches', moneyFull(r.if_launches_usd)],
        ['Band, P25–P75 · ' + esc(r.category || 'Uncategorized') + ' ×' + m.band_p25_factor + '–×' + m.band_p75_factor, moneyFull(r.band_low_usd) + ' – ' + moneyFull(r.band_high_usd)],
        ['× token odds', (r.odds * 100).toFixed(1) + '%'],
        ['Implied value', moneyFull(r.implied_value_usd), 1],
      ]) +
      '</div>' +
      '<h3>Anchors — the nearest traded comparables</h3>' +
      tbl('<th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th>', anchors) +
      '<h3>Token odds — the terms</h3><div class="math">' +
      mathRows([
        ['log TVL', m.odds_log_tvl],
        ['log age', m.odds_log_age],
        ['category token rate', (m.odds_cat_rate * 100).toFixed(1) + '%'],
        ['7-day growth', (m.odds_growth * 100).toFixed(1) + '%'],
      ]) +
      '</div>' +
      '<h3>Farm economics — ' + moneyFull(se.deposit) + ' deposit' + (scenarioActive() ? ' · your scenario' : '') + '</h3><div class="math">' +
      mathRows([
        ['Drop pool (' + sharePct + '% of launch)', moneyFull(Math.round(r.if_launches_usd * sharePct / 100))],
        ['Farming wallets assumed', m.farmers.toLocaleString('en-US')],
        ['Expected drop, odds-weighted', signedMoney(se.expectedDrop)],
        ['Gas — setup', '−$' + se.gasSetup.toFixed(0)],
        ['Gas — weekly actions', '−$' + se.gasWeekly.toFixed(0)],
        ['Gas — claim', '−$' + se.gasClaim.toFixed(0)],
        ['Opportunity cost', '−$' + se.opportunity.toFixed(2)],
        ['Net · ' + signedMoney(se.netHour) + ' / hour over ' + se.hours.toFixed(1) + 'h', signedMoney(se.net), 1],
        ['Net at the low end · ' + signedMoney(se.netLowHour) + ' / hour', signedMoney(se.netLow)],
        ['Break-even launch value', moneyFull(Math.round(se.breakeven))],
        ['Largest deposit that still pays', r.max_viable_deposit_usd === null ? 'none pays' : moneyFull(r.max_viable_deposit_usd) + ' (the plan cap)'],
      ]) +
      '</div>' +
      '<h3>Net by deposit tier — board assumptions</h3>' +
      tbl('<th class="num">Deposit</th><th class="num">Net</th><th class="num">Net / hour</th><th>Verdict</th>', tiers) +
      '</div>' +
      '<div><h3>Farm plan — nine steps</h3><ol class="farm">' + steps + '</ol></div></div></div>';
    on($('d-close'), 'click', function () { state.open = null; renderDetail(); renderBoard(); });
  }
  function renderMatrix() {
    var rows = R.rows;
    var W = 960, H = 560, L = 76, Rr = 24, T = 34, B = 52;
    var odds = rows.map(function (r) { return r.odds; }).sort(function (a, b) { return a - b; });
    var logs = rows.map(function (r) { return Math.log10(r.implied_value_usd); }).sort(function (a, b) { return a - b; });
    var medO = odds[Math.floor(odds.length / 2)];
    var medL = logs[Math.floor(logs.length / 2)];
    var minL = Math.floor(logs[0]), maxL = Math.ceil(logs[logs.length - 1]);
    var x = function (o) { return L + o * (W - L - Rr); };
    var y = function (l) { return T + (maxL - l) / (maxL - minL) * (H - T - B); };
    var col = { FARM: '#3fb68b', MARGINAL: '#f2b544', SKIP: '#98a2b3' };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="matrix-svg" role="img">';
    var qi = [0, 0, 0, 0];
    rows.forEach(function (r) {
      var q = (r.odds >= medO ? 1 : 0) + (Math.log10(r.implied_value_usd) >= medL ? 2 : 0);
      qi[q]++;
    });
    var qlab = function (qx, qy, anchor, label, n) {
      return '<text x="' + qx + '" y="' + qy + '" class="qlab"' + (anchor ? ' text-anchor="end"' : '') + '>' + label + ' · ' + n + '</text>';
    };
    s += qlab(W - Rr, T + 16, 1, 'Hunt', qi[3]) + qlab(L + 6, T + 16, 0, 'Big but unlikely', qi[2]) +
      qlab(W - Rr, H - B - 8, 1, 'Likely but small', qi[1]) + qlab(L + 6, H - B - 8, 0, 'Watch', qi[0]) +
      '<line x1="' + x(medO) + '" y1="' + T + '" x2="' + x(medO) + '" y2="' + (H - B) + '" class="cross"/>' +
      '<line x1="' + L + '" y1="' + y(medL) + '" x2="' + (W - Rr) + '" y2="' + y(medL) + '" class="cross"/>';
    for (var t = 0; t <= 4; t++) {
      var o = t / 4;
      s += '<line x1="' + x(o) + '" y1="' + (H - B) + '" x2="' + x(o) + '" y2="' + (H - B + 6) + '" class="tick"/>';
      s += '<text x="' + x(o) + '" y="' + (H - B + 22) + '" class="axis" text-anchor="middle">' + (o * 100) + '%</text>';
    }
    for (var e = minL; e <= maxL; e++) {
      s += '<line x1="' + (L - 6) + '" y1="' + y(e) + '" x2="' + L + '" y2="' + y(e) + '" class="tick"/>';
      s += '<text x="' + (L - 10) + '" y="' + (y(e) + 4) + '" class="axis" text-anchor="end">' + money(Math.pow(10, e)) + '</text>';
    }
    s += '<text x="' + ((W + L) / 2) + '" y="' + (H - 6) + '" class="axis" text-anchor="middle">Token odds</text>';
    s += '<text x="14" y="' + ((H - B + T) / 2) + '" class="axis" text-anchor="middle" transform="rotate(-90 14 ' + ((H - B + T) / 2) + ')">Implied value (log)</text>';
    rows.forEach(function (r) {
      s += '<circle data-slug="' + esc(r.slug) + '" cx="' + x(r.odds).toFixed(1) + '" cy="' + y(Math.log10(r.implied_value_usd)).toFixed(1) +
        '" r="' + (r.rank <= 5 ? 7 : 5) + '" fill="' + col[scenarioEconomics(r).verdict] + '" class="dot"><title>' + esc(r.name) + ' — #' + r.rank + ', ' + money(r.implied_value_usd) + ', ' + Math.round(r.odds * 100) + '% odds, ' + scenarioEconomics(r).verdict + '</title></circle>';
    });
    rows.slice(0, 3).forEach(function (r) {
      s += '<text x="' + (x(r.odds) + 10) + '" y="' + (y(Math.log10(r.implied_value_usd)) + 4) + '" class="dotlabel">' + esc(r.name) + '</text>';
    });
    s += '</svg>';
    s += '<p class="legend"><span class="lg"><i style="background:#3fb68b"></i>Farm</span><span class="lg"><i style="background:#f2b544"></i>Marginal</span><span class="lg"><i style="background:#98a2b3"></i>Skip</span><span class="muted"> · medians ' + Math.round(medO * 100) + '% · ' + money(Math.pow(10, medL)) + '</span></p>';
    $('matrix').innerHTML = s;
    $('matrix').querySelectorAll('circle[data-slug]').forEach(function (c) {
      c.addEventListener('click', function () {
        state.open = c.getAttribute('data-slug');
        qa('#tabs .tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === 'board'); });
        ['board', 'matrix', 'method', 'live', 'all'].forEach(function (t) { $('tab-' + t).hidden = t !== 'board'; });
        refresh();
        $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }
  function renderLive() {
    var html = R.live.map(function (r, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + money(r.mcap_usd) + '</td>' +
        '<td class="num">' + (r.mcap_tvl === null ? '—' : r.mcap_tvl + '×') + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
    $('live-rows').innerHTML = html;
  }
  function renderSetAside() {
    var q = state.qAll.trim().toLowerCase();
    var rows = R.setaside.filter(function (r) {
      if (state.group && r.group !== state.group) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var labels = {};
    R.ledger.forEach(function (g) { labels[g.key] = g.label; });
    $('all-rows').innerHTML = rows.map(function (r, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + money(r.mcap_usd) + '</td>' +
        '<td>' + esc(labels[r.group] || r.group) + '</td>' +
        '<td class="cat">' + esc(r.detail) + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="cat">No protocol matches these filters.</td></tr>';
    $('count-all').textContent = 'Showing ' + rows.length + ' of ' + R.setaside.length + ' unranked protocols';
  }
  function fillFilters() {
    var cats = {}, chains = {};
    R.rows.forEach(function (r) {
      if (r.category) cats[r.category] = 1;
      r.chains.forEach(function (c) { chains[c] = 1; });
    });
    var fill = function (id, items) {
      var sel = $(id);
      items.forEach(function (it) {
        var o = document.createElement('option'); o.value = it[0]; o.textContent = it[1]; sel.appendChild(o);
      });
    };
    fill('f-cat', Object.keys(cats).sort().map(function (c) { return [c, c]; }));
    fill('f-chain', Object.keys(chains).sort().map(function (c) { return [c, c]; }));
    fill('f-group', R.ledger.filter(function (g) { return g.key.indexOf('ranked') !== 0; }).map(function (g) { return [g.key, g.label + ' (' + g.count + ')']; }));
  }

  function refresh() { renderBoard(); renderDetail(); }
  function exportRows() {
    return visibleRows().map(function (r) {
      var se = scenarioEconomics(r);
      return {
        rank: r.rank, rank_low: r.rank_low, rank_high: r.rank_high, name: r.name, slug: r.slug,
        category: r.category || '', chains: r.chains.join('|'), tvl_usd: r.tvl_usd,
        change_7d_pct: r.change_7d, age_days: r.age_days, odds: r.odds,
        if_launches_usd: r.if_launches_usd, implied_value_usd: r.implied_value_usd,
        band_low_usd: r.band_low_usd, band_high_usd: r.band_high_usd,
        verdict: se.verdict, net_usd: Math.round(se.net), net_hour_usd: Math.round(se.netHour * 100) / 100,
        breakeven_usd: Math.round(se.breakeven), on_watchlist: r.on_watchlist,
      };
    });
  }
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  on($('export-csv'), 'click', function () {
    var rows = exportRows();
    var cols = rows.length ? Object.keys(rows[0]) : [];
    var cell = function (v) { var s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var csv = [cols.join(',')].concat(rows.map(function (r) { return cols.map(function (c) { return cell(r[c]); }).join(','); })).join('\n');
    download('token-radar-' + R.as_of + '.csv', csv, 'text/csv');
  });
  on($('export-json'), 'click', function () {
    download('token-radar-' + R.as_of + '.json', JSON.stringify({ as_of: R.as_of, model: R.model_version, checksum: R.checksum, rows: exportRows() }, null, 2), 'application/json');
  });

  on($('q'), 'input', function (e) { state.q = e.target.value; refresh(); });
  on($('f-cat'), 'change', function (e) { state.cat = e.target.value; refresh(); });
  on($('f-chain'), 'change', function (e) { state.chain = e.target.value; refresh(); });
  on($('f-tvl'), 'change', function (e) { state.minTvl = Number(e.target.value); refresh(); });
  on($('f-sort'), 'change', function (e) {
    state.sort = e.target.value;
    state.dir = state.sort === 'name' || state.sort === 'verdict' ? 1 : -1;
    refresh();
  });

  function bindGroup(sel, fn) {
    qa(sel).forEach(function (btn) {
      on(btn, 'click', function () {
        qa(sel).forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        fn(btn);
      });
    });
  }
  bindGroup('#pills-verdict .pill', function (b) { state.verdict = b.getAttribute('data-v'); refresh(); });
  bindGroup('#pills-tier .pill', function (b) { state.tier = b.getAttribute('data-t'); refresh(); });
  bindGroup('#tabs .tab', function (b) {
    ['board', 'matrix', 'method', 'live', 'all'].forEach(function (t) { $('tab-' + t).hidden = t !== b.getAttribute('data-tab'); });
  });

  qa('#board thead th').forEach(function (th) {
    on(th, 'click', function () {
      var k = th.getAttribute('data-k');
      if (!k) return;
      if (state.sort === k) { state.dir = -state.dir; }
      else { state.sort = k; state.dir = (k === 'name' || k === 'verdict' || k === 'rank') ? 1 : -1; }
      refresh();
    });
  });

  on($('rows'), 'click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    state.open = state.open === slug ? null : slug;
    refresh();
    if (state.open) $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function renderScenarioNote() {
    var note = $('scenario-note');
    if (!scenarioActive()) { note.hidden = true; note.textContent = ''; return; }
    var parts = [];
    if (state.deposit !== '') parts.push('$' + Number(state.deposit).toLocaleString('en-US') + ' deposit');
    if (state.share !== 5) parts.push(state.share + '% drop share');
    if (state.weeks !== 0) parts.push(state.weeks + ' weeks');
    note.hidden = false;
    note.textContent = 'Scenario: ' + parts.join(' · ') + ' — verdicts re-priced; ranks never move.';
  }

  function scenarioChanged() {
    $('sc-share-val').textContent = state.share + '%';
    $('sc-weeks-val').textContent = state.weeks === 0 ? 'Row default' : state.weeks + ' wk';
    renderScenarioNote();
    renderKpis();
    renderBoard();
    renderDetail();
    renderMatrix();
  }

  on($('sc-deposit'), 'change', function (e) { state.deposit = e.target.value; scenarioChanged(); });
  on($('sc-share'), 'input', function (e) { state.share = Number(e.target.value); scenarioChanged(); });
  on($('sc-weeks'), 'input', function (e) { state.weeks = Number(e.target.value); scenarioChanged(); });
  on($('sc-reset'), 'click', function () {
    state.deposit = ''; state.share = 5; state.weeks = 0;
    $('sc-deposit').value = ''; $('sc-share').value = '5'; $('sc-weeks').value = '0';
    scenarioChanged();
  });

  on($('q-all'), 'input', function (e) { state.qAll = e.target.value; renderSetAside(); });
  on($('f-group'), 'change', function (e) { state.group = e.target.value; renderSetAside(); });

  fillFilters();
  renderKpis();
  renderLedger();
  renderIntegrity();
  renderEvidence();
  renderMethod();
  renderMatrix();
  renderLive();
  renderSetAside();
  renderBoard();
})();
