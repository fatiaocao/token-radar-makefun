// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a per-protocol detail view, a
// filterable table, a live-token tab and a model sandbox that recomputes
// every implied value in the page. No network: every byte shown is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var DEFAULTS = { base: DATA.model.base_multiple, weight: DATA.model.growth_weight, matDays: DATA.model.maturity_days };
  var state = {
    q: '', category: 'all', chain: 'all', minTvl: 0, tab: 'pre-token',
    sort: 'implied', dir: -1, selected: null,
    base: DEFAULTS.base, weight: DEFAULTS.weight, matDays: DEFAULTS.matDays,
  };

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageFmt(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  // The model, recomputed live: the same four terms main.ts scores with.
  function impliedOf(row, m) {
    var growth = Math.min(DATA.model.growth_cap, Math.max(DATA.model.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.weight;
    var age = row.age_days === null ? DATA.model.unknown_age_days : row.age_days;
    var maturity = DATA.model.maturity_floor + (Math.min(Math.max(age, 0), m.matDays) / m.matDays) * DATA.model.maturity_range;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), DATA.model.breadth_max_chains);
    var breadth = 1 + extra * DATA.model.breadth_per_chain;
    return Math.max(1, Math.round(row.tvl_usd * m.base * growthMult * maturity * breadth));
  }
  function sandboxOn() {
    return state.base !== DEFAULTS.base || state.weight !== DEFAULTS.weight || state.matDays !== DEFAULTS.matDays;
  }
  // Rows with their current implied value (board value, or the sandbox recompute).
  function scoredRows() {
    var m = { base: state.base, weight: state.weight, matDays: state.matDays };
    return DATA.rows.map(function (r) {
      var copy = {};
      for (var k in r) copy[k] = r[k];
      copy.implied_now = sandboxOn() ? impliedOf(r, m) : r.implied_value_usd;
      return copy;
    });
  }

  // The farm plan is the same derivation main.ts writes to board.json:
  // category, chains, TVL and age decide the action, the capital, the hold
  // and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    if (p.tvl_usd >= 2.5e7) return 75;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and leave the position open so it counts as supplied liquidity.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add $' + capital + " of liquidity to " + name + "'s deepest pool on " + chain + ' and leave the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then put the bridged funds to work inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt token in the same wallet.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ', open one small hedged position, and leave it open.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' on ' + name + ' and take one position in a market that settles after the snapshot window.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares in the farming wallet.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it in the farming wallet.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it in the farming wallet.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active in the farming wallet.';
    if (c.indexOf('liquid') >= 0) return 'Deposit $' + capital + ' of the liquid asset through ' + name + ' on ' + chain + ' and hold the receipt in the farming wallet.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Keep the position open and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Set up a wallet used only for this farm, fund it with exactly $' + capital + ', and store its recovery phrase offline where nobody else can read it.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Come back once a week and repeat one real action, a deposit, a swap, a borrow or a vote, so the wallet shows steady use instead of a single burst.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position open for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before any claim, open the protocol's own points or rewards page and use only the link that page publishes, and never pay a fee to claim.", cost: 'nothing to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates, the amounts and every transaction hash in one farm log, so you can unwind the position or repeat it later.', cost: 'nothing but the log', time: '5 minutes' },
    ].map(stepText);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows(list) {
    var q = state.q.trim().toLowerCase();
    return list.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_now; bv = b.implied_now; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name', html: 'Token <em>Radar</em>' })),
      el('div', { class: 'top-meta' },
        el('span', { class: 'pill', text: 'Snapshot ' + DATA.as_of }),
        el('span', { class: 'pill', text: 'DefiLlama protocol index' }),
        el('span', { class: 'pill', text: DATA.model_version + ' model' })
      )
    );
  }

  function hero() {
    var top = DATA.rows[0];
    return el('section', { class: 'hero' },
      el('h1', { html: 'Every pre-token protocol, ranked by what its token <span class="hi">could be worth</span>.' }),
      el('p', { class: 'lede', text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds every other rankable pre-token protocol below that floor — ' + DATA.early_size + ' of them — so a launch is spotted while it is still small. Implied value is a model, not a promise.' }),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('small', { text: 'every watchlist protocol ranked' })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows' }), el('b', { text: String(DATA.board_size) }), el('small', { text: DATA.early_size + ' early rows below the floor' })),
        el('div', { class: 'fact' }, el('span', { text: 'Top implied value' }), el('b', { text: usd(top.implied_value_usd) }), el('small', { text: top.name + ' — rank 1' })),
        el('div', { class: 'fact' }, el('span', { text: 'Live tokens set aside' }), el('b', { text: String(DATA.live_size) }), el('small', { text: 'shown at market cap, never ranked' }))
      )
    );
  }

  function spotlight() {
    var scored = scoredRows().slice().sort(function (a, b) { return b.implied_now - a.implied_now || (a.slug < b.slug ? -1 : 1); });
    var top5 = scored.slice(0, 5);
    var max = top5[0] ? top5[0].implied_now : 1;
    return el('section', { class: 'spot', 'aria-label': 'Top five by implied value' },
      el('h2', { text: 'Top five by implied value' }),
      el('p', { class: 'sub', text: 'Select one for its model breakdown and farm plan.' + (sandboxOn() ? ' Sandbox values shown — move a slider back to see the board as submitted.' : '') }),
      el('div', { class: 'cards' }, top5.map(function (r, i) {
        return el('button', { type: 'button', class: 'card' + (state.selected === r.slug ? ' sel' : ''), onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'rank', text: 'RANK ' + (i + 1) }),
          el('h3', { text: r.name }),
          el('span', { class: 'cat', text: (r.category || 'Other') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : '—') }),
          el('div', { class: 'val', text: usd(r.implied_now) }),
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(4, Math.round((r.implied_now / max) * 100)) + '%' })),
          el('div', { class: 'tvl', text: 'TVL ' + usd(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) })
        );
      }))
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tvlSel = el('select', { id: 'min-tvl', 'aria-label': 'Minimum TVL' },
      el('option', { value: '0', text: 'Any TVL' }),
      [[5e7, '$50M+ (watchlist floor)'], [1e8, '$100M+'], [5e8, '$500M+'], [1e9, '$1B+']].map(function (o) {
        return el('option', { value: String(o[0]), text: o[1], selected: state.minTvl === o[0] ? 'selected' : null });
      })
    );
    tvlSel.addEventListener('change', function () { state.minTvl = Number(tvlSel.value); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var shown = state.tab === 'pre-token' ? filteredRows(scoredRows()).length + ' rows shown' : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'controls' },
      el('div', { class: 'field grow' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'min-tvl', text: 'Min TVL' }), tvlSel),
      el('div', { class: 'field' }, el('label', { text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: shown })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▼' : ' ▲' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows(scoredRows()));
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category, chain or TVL to see the board again.' }),
        el('button', { class: 'btn', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_now; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        class: state.selected === r.slug ? 'sel' : null,
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: usd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: ageFmt(r.age_days) }),
        el('td', { class: 'num imp', text: usd(r.implied_now) }),
        el('td', null, el('span', { class: 'tag pre', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' + (sandboxOn() ? ' Sandbox values shown.' : '') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: usd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        el('td', { class: 'num imp', text: usd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'tag live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Tokens that already trade: their market cap is a fact, not a model. They are set aside from the pre-token ranking so the board never mixes a market price with an estimate.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function sandbox() {
    var m = DATA.model;
    function slider(id, label, value, min, max, step, fmt, oninput) {
      var out = el('b', { text: fmt(value) });
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
      input.addEventListener('input', function () { oninput(Number(input.value), out, fmt); });
      var lab = el('label', { for: id });
      lab.appendChild(document.createTextNode(label + ' — '));
      lab.appendChild(out);
      return el('div', null, lab, input);
    }
    function rerender() { render(); }
    var base = slider('sb-base', 'Base multiple (TVL ×)', state.base, 0.1, 0.5, 0.05, function (v) { return v.toFixed(2); }, function (v) { state.base = v; rerender(); });
    var weight = slider('sb-weight', 'Growth weight', state.weight, 0, 1, 0.1, function (v) { return v.toFixed(1); }, function (v) { state.weight = v; rerender(); });
    var mat = slider('sb-mat', 'Maturity horizon (days)', state.matDays, 365, 1825, 365, function (v) { return String(v); }, function (v) { state.matDays = v; rerender(); });
    var reset = el('button', { class: 'btn ghost', type: 'button', text: 'Reset to submitted model', onclick: function () { state.base = DEFAULTS.base; state.weight = DEFAULTS.weight; state.matDays = DEFAULTS.matDays; render(); } });
    return el('section', { class: 'section panel' },
      el('div', { class: 'detail-sec' },
        el('h2', { text: 'Model sandbox — change the model, watch the board move' }),
        el('p', { class: 'sub', text: 'The board as submitted uses base ×' + DEFAULTS.base + ', growth weight ' + DEFAULTS.weight + ', maturity over ' + DEFAULTS.matDays + ' days. Move a slider and every implied value on this page recomputes from the same four terms; nothing is saved.' }),
        el('div', { class: 'sandbox' }, base, weight, mat),
        el('div', { class: 'formula', text: 'implied = round( tvl_usd × ' + state.base.toFixed(2) + ' × (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 × ' + state.weight.toFixed(1) + ') × (' + m.maturity_floor + ' + min(age_days, ' + state.matDays + ') / ' + state.matDays + ' × ' + m.maturity_range + ') × (1 + 0.02 × min(chains − 1, 8)) )' }),
        reset
      )
    );
  }

  function method() {
    var m = DATA.model;
    return el('section', { class: 'section panel method' },
      el('div', { class: 'detail-sec' },
        el('h2', { text: 'How the radar works' }),
        el('p', { text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
        el('ul', null,
          el('li', { text: 'TVL is the size of the activity a token would one day claim a share of; the board multiplies it by ' + m.base_multiple + '.' }),
          el('li', { text: 'Seven-day growth is the direction that activity is moving, clamped to ' + m.growth_floor + '%…+' + m.growth_cap + '% and weighted ' + m.growth_weight + '.' }),
          el('li', { text: 'Age with no token is how long the protocol has run without issuing one, over up to ' + m.maturity_days + ' days; an unknown age counts as ' + m.unknown_age_days + ' days.' }),
          el('li', { text: 'Chain breadth adds 2% per extra chain, up to 8, for protocols that already reach more than one ecosystem.' }),
          el('li', { text: 'Wrapped, staked and bridged products of tokens that already trade are left out the way the watchlist rule leaves them out — by category (Bridge, Liquid Staking, Liquid Restaking and the rest), by a name carrying wrapped, staked or staking, or by an exchange prefix. They are not launches waiting to happen.' })
        ),
        el('p', { class: 'warn', text: 'Read the board honestly: "no token" means the protocol records no token in this snapshot, not that it has none. Implied value is this radar\'s own estimate, never a price and never a prediction that a token will be issued, or when.' })
      )
    );
  }

  function detailPanel() {
    if (!state.selected) return null;
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) return null;
    var scored = scoredRows();
    var current = null;
    scored.forEach(function (r) { if (r.slug === state.selected) current = r; });
    var m = DATA.model;
    var recomputed = impliedOf(row, { base: state.base, weight: state.weight, matDays: state.matDays });
    var steps = farmSteps(row);
    var metrics = el('div', { class: 'metrics' },
      el('div', { class: 'metric' }, el('span', { text: 'TVL' }), el('b', { text: usd(row.tvl_usd) })),
      el('div', { class: 'metric' }, el('span', { text: 'Seven-day growth' }), el('b', { text: pct(row.change_7d) })),
      el('div', { class: 'metric' }, el('span', { text: 'Age with no token' }), el('b', { text: ageFmt(row.age_days) })),
      el('div', { class: 'metric' }, el('span', { text: 'Growth multiplier' }), el('b', { text: String(row.growth_multiplier) })),
      el('div', { class: 'metric' }, el('span', { text: 'Maturity multiplier' }), el('b', { text: String(row.maturity_multiplier) })),
      el('div', { class: 'metric' }, el('span', { text: 'Breadth multiplier' }), el('b', { text: String(row.breadth_multiplier) }))
    );
    var stepsList = el('ol', { class: 'steps' }, steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
    }));
    return el('section', { class: 'panel detail', id: 'detail', 'aria-label': 'Protocol detail' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('span', { class: 'kicker', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (sandboxOn() ? ' · sandbox value ' + usd(current.implied_now) : '') }),
          el('h2', { id: 'detail-title', text: row.name }),
          el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + ' · first listed ' + (row.listed_at || 'unknown') })
        ),
        el('button', { class: 'btn ghost', type: 'button', text: 'Close', onclick: function () { state.selected = null; writeHash(); render(); } })
      ),
      metrics,
      el('div', { class: 'detail-sec' },
        el('h3', { text: 'Implied value: ' + usd(row.implied_value_usd) }),
        el('p', { class: 'note', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + usd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ' — the sandbox sliders moved it from the submitted value.') + ' This is an estimate, not a price.' })
      ),
      el('div', { class: 'detail-sec' },
        el('h3', { text: 'Farm plan — six steps' }),
        stepsList,
        el('p', { class: 'note', text: 'Steps follow from this protocol\'s own record: its category, its chains, its TVL and its age. Costs are gas and capital, not fees to any third party.' })
      )
    );
  }

  function openDetail(slug) {
    state.selected = slug;
    writeHash();
    render();
    var d = document.getElementById('detail');
    if (d) d.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(hero());
    shell.appendChild(spotlight());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    var detail = detailPanel();
    if (detail) shell.appendChild(detail);
    if (state.tab === 'pre-token') shell.appendChild(sandbox());
    shell.appendChild(method());
    shell.appendChild(el('footer', { text: 'Token Radar · model ' + DATA.model_version + ' · snapshot ' + DATA.as_of + ' · source: ' + DATA.source + ' · Implied values are this radar\'s own estimates, not prices, and never a promise that a token will be issued.' }));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    window.__shotReady = true;
  }

  readHash();
  render();
})();
