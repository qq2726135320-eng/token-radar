// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the live-token set, the comparables table and a per-protocol detail
// drawer with the model's own inputs and the protocol's farm plan. No network: every byte it
// shows is in data.js. State lives in the URL hash, so a view can be linked: #tab=board|live|
// multiples, #q=, #category=, #chain=, #sort=implied|tvl|change|age|name, #p=<slug> for the detail.
//
// The model, in one function: the page recomputes a row from the snapshot figures and checks the
// value main.ts wrote, so the number on screen is the model's, not a pasted figure:
//
//   implied = TVL x category multiple x growth x maturity x breadth
//
// The category multiple is the median market-cap / TVL of the live-token protocols in the
// protocol's own category (at least 4 of them, else the median over every live-token protocol),
// clamped to [0.05, 1.00]. Growth is the 7-day TVL change clamped to [-50, 100] per cent.
// Maturity rises with the days since DefiLlama began tracking the protocol. Breadth rises with
// the chains it runs on. The farm plan is generated in the page too, from the same figures.

var DATA = window.RADAR || { rows: [], live: [], multiples: [], model: {}, as_of: '', floor_usd: 0 };
var MODEL = DATA.model || {};

var state = { q: '', category: 'all', chain: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function money(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}

function moneyFull(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function changeText(v) {
  if (v === null || v === undefined) return { text: '—', cls: 'flat' };
  var t = (v > 0 ? '+' : '') + v.toFixed(1) + '%';
  return { text: t, cls: v > 0 ? 'up' : v < 0 ? 'down' : 'flat' };
}

function ageText(days) {
  if (days === null || days === undefined) return '—';
  if (days >= 365) return (days / 365).toFixed(1) + 'y';
  return days + 'd';
}

function el(tag, attrs, children) {
  var node = document.createElement(tag);
  attrs = attrs || {};
  for (var k in attrs) {
    if (k === 'text') node.textContent = attrs[k];
    else if (k === 'html') node.innerHTML = attrs[k];
    else if (k === 'onclick') node.addEventListener('click', attrs[k]);
    else if (k === 'onchange') node.addEventListener('change', attrs[k]);
    else if (k === 'oninput') node.addEventListener('input', attrs[k]);
    else if (k === 'onkeydown') node.addEventListener('keydown', attrs[k]);
    else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
  }
  (children || []).forEach(function (c) { if (c !== null && c !== undefined) node.appendChild(c); });
  return node;
}

/** The model in one function: recompute a row's implied value from its own figures. */
function impliedOf(row) {
  var growth = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d,
    MODEL.growth_floor === undefined ? -50 : MODEL.growth_floor,
    MODEL.growth_cap === undefined ? 100 : MODEL.growth_cap);
  var growthMult = 1 + (growth / 100) * (MODEL.growth_weight === undefined ? 0.55 : MODEL.growth_weight);
  var age = row.age_days === null || row.age_days === undefined
    ? (MODEL.unknown_age_days === undefined ? 365 : MODEL.unknown_age_days)
    : row.age_days;
  var maturity = (MODEL.maturity_floor === undefined ? 0.75 : MODEL.maturity_floor) +
    (Math.min(Math.max(age, 0), MODEL.maturity_days === undefined ? 1095 : MODEL.maturity_days) /
      (MODEL.maturity_days === undefined ? 1095 : MODEL.maturity_days)) *
    (MODEL.maturity_range === undefined ? 0.25 : MODEL.maturity_range);
  var breadth = 1 + (MODEL.breadth_per_chain === undefined ? 0.04 : MODEL.breadth_per_chain) *
    Math.min((row.chains || []).length, MODEL.breadth_max_chains === undefined ? 4 : MODEL.breadth_max_chains);
  var multiple = row.category_multiple === undefined ? 0.2 : row.category_multiple;
  var implied = Math.max(1, Math.min(
    MODEL.implied_cap === undefined ? 8000000000 : MODEL.implied_cap,
    Math.round(row.tvl_usd * multiple * growthMult * maturity * breadth)));
  return { implied: implied, growthPct: growth, growthMult: growthMult, maturity: maturity, breadth: breadth, multiple: multiple, age: age };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(row) {
  if (row.tvl_usd >= 5000000000) return 250;
  if (row.tvl_usd >= 1000000000) return 150;
  if (row.tvl_usd >= 100000000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(row) {
  var age = row.age_days;
  if (age === null || age === undefined) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(row, capital, chain) {
  var c = (row.category || '').toLowerCase();
  var name = row.name;
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
    return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and borrow $20 against it, then repay the borrow.';
  if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0)
    return 'Provide $' + capital + ' of liquidity to ' + name + '\'s main USDC pool on ' + chain + ' and keep the position open.';
  if (c.indexOf('yield aggregator') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0)
    return 'Deposit $' + capital + ' into the highest-TVL ' + name + ' vault on ' + chain + ' and keep the shares.';
  if (c.indexOf('yield') >= 0)
    return 'Deposit $' + capital + ' into ' + name + '\'s top vault on ' + chain + ' and keep the receipt.';
  if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0)
    return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
    return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' and keep the receipt token.';
  if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0)
    return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
  if (c.indexOf('prediction') >= 0)
    return 'Fund $' + capital + ' and place one market position on ' + name + ', then settle it.';
  if (c.indexOf('stable') >= 0)
    return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.';
  if (c.indexOf('rwa') >= 0)
    return 'Mint $' + capital + ' of the protocol\'s yield-bearing asset on ' + chain + ' and hold it.';
  if (c.indexOf('insurance') >= 0)
    return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
  if (c.indexOf('privacy') >= 0)
    return 'Deposit $' + capital + ' into ' + name + '\'s shielded pool on ' + chain + ' and withdraw it later.';
  if (c.indexOf('chain') >= 0)
    return 'Bridge $' + capital + ' to ' + name + '\'s chain and use its flagship app once.';
  if (c.indexOf('oracle') >= 0)
    return 'Stake $' + capital + ' to back ' + name + '\'s feed on ' + chain + ' and keep the stake.';
  if (c.indexOf('index') >= 0)
    return 'Buy $' + capital + ' of the ' + name + ' index token on ' + chain + ' and hold it.';
  if (c.indexOf('liquidity manager') >= 0 || c.indexOf('liquid manager') >= 0)
    return 'Deposit $' + capital + ' into a ' + name + ' managed pool on ' + chain + ' and keep the position.';
  if (c.indexOf('basis') >= 0)
    return 'Deposit $' + capital + ' into ' + name + '\'s basis vault on ' + chain + ' and hold the shares.';
  return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
}

/** The category's weekly qualifying action, in the words a farmer can follow. */
function weeklyFor(row) {
  var c = (row.category || '').toLowerCase();
  var name = row.name;
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
    return 'Adjust the supply a little each week, or repay and re-borrow a small amount on ' + name + '.';
  if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0)
    return 'Swap a small amount through ' + name + '\'s main pool each week, in both directions.';
  if (c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0)
    return 'Claim the vault\'s yield each week and redeposit it into the same ' + name + ' vault.';
  if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0)
    return 'Bridge a small amount through ' + name + ' each week, to a different destination chain.';
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
    return 'Top up the stake by a small amount each week and check the rewards page on ' + name + '.';
  if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0)
    return 'Open and close one small position on ' + name + ' each week and keep the margin posted.';
  if (c.indexOf('prediction') >= 0) return 'Place one small market position on ' + name + ' each week.';
  if (c.indexOf('stable') >= 0) return 'Mint or redeem a small amount through ' + name + ' each week.';
  if (c.indexOf('rwa') >= 0) return 'Check the yield accrual on ' + name + ' each week and top up a small amount.';
  return 'Use ' + name + ' once a week: a deposit, a swap, a vote or a claim, and keep the receipts.';
}

/** A protocol's farm plan: six steps, each an action with a cost and a time. */
function farmStepsFor(row) {
  var chain = (row.chains && row.chains.length > 0) ? row.chains[0] : 'its main chain';
  var capital = capitalFor(row);
  var hold = holdDaysFor(row);
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: actionFor(row, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
    { text: weeklyFor(row), cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
    { text: 'Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
  ];
}

function readHash() {
  var hash = window.location.hash.replace(/^#/, '');
  var params = new URLSearchParams(hash);
  state.tab = params.get('tab') || 'board';
  state.q = params.get('q') || '';
  state.category = params.get('category') || 'all';
  state.chain = params.get('chain') || 'all';
  state.sort = params.get('sort') || 'implied';
  state.selected = params.get('p');
}

function writeHash() {
  var params = new URLSearchParams();
  if (state.tab !== 'board') params.set('tab', state.tab);
  if (state.q) params.set('q', state.q);
  if (state.category !== 'all') params.set('category', state.category);
  if (state.chain !== 'all') params.set('chain', state.chain);
  if (state.sort !== 'implied') params.set('sort', state.sort);
  if (state.selected) params.set('p', state.selected);
  var h = params.toString();
  window.history.replaceState(null, '', h ? '#' + h : window.location.pathname + window.location.search);
}

function filteredRows() {
  var q = state.q.trim().toLowerCase();
  return DATA.rows.filter(function (r) {
    if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
    if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
    if (q) {
      var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
}

function sortedRows(list) {
  var key = state.sort;
  return list.slice().sort(function (a, b) {
    var d = 0;
    if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
    else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
    else if (key === 'change') d = (a.change_7d || 0) - (b.change_7d || 0);
    else if (key === 'age') d = (a.age_days || 0) - (b.age_days || 0);
    else if (key === 'name') d = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    if (d === 0) d = a.rank - b.rank;
    return d * state.dir;
  });
}

function openDetail(slug) { state.selected = slug; writeHash(); render(); }
function closeDetail() { state.selected = null; writeHash(); render(); }

function sortHeader(key, label) {
  var btn = el('button', { type: 'button', class: 'sortbtn', onclick: function () {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
    writeHash(); render();
  } }, [el('span', { text: label }), state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null]);
  return el('th', { class: key === 'implied' || key === 'tvl' || key === 'change' || key === 'age' ? 'num' : '' }, [btn]);
}

function renderBoard(list) {
  var top = DATA.rows.length > 0 ? DATA.rows[0].implied_value_usd : 1;
  var head = el('div', { class: 'panel-head' }, [
    el('h2', { text: 'The board' }),
    el('p', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
  ]);
  if (list.length === 0) {
    return el('div', { class: 'panel' }, [head, el('div', { class: 'empty' }, [
      el('h2', { text: 'No protocol matches that filter' }),
      el('p', { text: 'Clear the search or pick another category to see the board again.' }),
      el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } }),
    ])]);
  }
  var thead = el('thead', {}, [el('tr', {}, [
    sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'),
    el('th', { text: 'Category' }), el('th', { text: 'Chains' }),
    sortHeader('tvl', 'TVL'), sortHeader('change', '7d'), sortHeader('age', 'Age'),
    sortHeader('implied', 'Implied value'),
  ])]);
  var tbody = el('tbody', {}, list.map(function (r) {
    var ch = changeText(r.change_7d);
    var tr = el('tr', {
      'data-selected': state.selected === r.slug ? 'true' : 'false',
      class: r.rank <= 3 ? 'top3' : '',
      tabindex: '0',
      onclick: function () { openDetail(r.slug); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } },
    }, [
      el('td', {}, [el('span', { class: 'rankbadge num', text: String(r.rank) })]),
      el('td', { class: 'namecell' }, [el('b', { text: r.name }), el('span', { text: r.slug })]),
      el('td', {}, [el('span', { class: 'tag', text: r.category || 'Other' })]),
      el('td', { class: 'num', text: (r.chains || []).slice(0, 2).join(', ') + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '') }),
      el('td', { class: 'num', text: money(r.tvl_usd) }),
      el('td', { class: 'num ' + ch.cls, text: ch.text }),
      el('td', { class: 'num', text: ageText(r.age_days) }),
      el('td', { class: 'num' }, [
        el('span', { class: 'implied num', text: money(r.implied_value_usd) }),
        el('div', { class: 'bar' }, [el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / top) * 100)) + '%' })]),
      ]),
    ]);
    return tr;
  }));
  return el('div', { class: 'panel' }, [head, el('table', { class: 'board' }, [thead, tbody])]);
}

function renderLive() {
  var head = el('div', { class: 'panel-head' }, [
    el('h2', { text: 'Live token' }),
    el('p', { class: 'sub', text: 'Protocols whose token already trades, by market cap. The market\'s own values — never mixed into the ranked board — and the comparables that price it.' }),
  ]);
  var thead = el('thead', {}, [el('tr', {}, [
    el('th', { text: 'Protocol' }), el('th', { text: 'Category' }),
    el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }),
    el('th', { class: 'num', text: 'Mcap / TVL' }), el('th', { class: 'num', text: '7d' }),
  ])]);
  var tbody = el('tbody', {}, DATA.live.map(function (r) {
    var ch = changeText(r.change_7d);
    return el('tr', {}, [
      el('td', { class: 'namecell' }, [el('b', { text: r.name }), el('span', { text: r.slug })]),
      el('td', {}, [el('span', { class: 'tag', text: r.category || 'Other' })]),
      el('td', { class: 'num', text: money(r.tvl_usd) }),
      el('td', { class: 'num', text: money(r.mcap_usd) }),
      el('td', { class: 'num', text: r.mcap_tvl === null ? '—' : r.mcap_tvl.toFixed(2) + 'x' }),
      el('td', { class: 'num ' + ch.cls, text: ch.text }),
    ]);
  }));
  return el('div', { class: 'panel' }, [head, el('table', { class: 'board' }, [thead, tbody])]);
}

function renderMultiples() {
  var head = el('div', { class: 'panel-head' }, [
    el('h2', { text: 'Comparables' }),
    el('p', { class: 'sub', text: 'How each category is priced: the median market-cap / TVL of its live-token protocols. A category with fewer than 4 live protocols is priced at the global median of ' + DATA.global_multiple.toFixed(2) + 'x. Multiples are clamped to [0.05, 1.00].' }),
  ]);
  var thead = el('thead', {}, [el('tr', {}, [
    el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Live protocols' }), el('th', { class: 'num', text: 'Median mcap / TVL' }),
  ])]);
  var tbody = el('tbody', {}, DATA.multiples.map(function (m) {
    return el('tr', {}, [
      el('td', {}, [el('span', { class: 'tag', text: m.category })]),
      el('td', { class: 'num', text: String(m.comparables) }),
      el('td', { class: 'num', text: m.multiple.toFixed(2) + 'x' }),
    ]);
  }));
  return el('div', { class: 'panel' }, [head, el('table', { class: 'board' }, [thead, tbody])]);
}

function renderDetail() {
  var row = null;
  for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) { row = DATA.rows[i]; break; }
  if (!row) return null;
  var m = impliedOf(row);
  var steps = farmStepsFor(row);
  var ch = changeText(row.change_7d);
  var multipleNote = row.comparables >= 4
    ? 'the median of ' + row.comparables + ' live ' + (row.category || 'Other') + ' protocols'
    : 'the global median (fewer than 4 live ' + (row.category || 'Other') + ' protocols)';
  return el('aside', { class: 'drawer', role: 'dialog', 'aria-label': row.name + ' detail' }, [
    el('button', { class: 'close', type: 'button', text: 'Close', onclick: closeDetail }),
    el('h2', { text: '#' + row.rank + ' ' + row.name }),
    el('p', { class: 'meta', text: (row.category || 'Other') + ' · ' + (row.chains || []).join(', ') + ' · tracked since ' + (row.listed_at || 'unknown') }),
    el('section', {}, [
      el('h3', { text: 'Implied value' }),
      el('p', { html: '<span class="implied num" style="font-size:26px">' + money(row.implied_value_usd) + '</span>' }),
      el('p', { class: 'note', text: 'Recomputed from the figures below: ' + moneyFull(m.implied) + '. A model, not a promise — and "no token recorded" is not proof the protocol has none.' }),
    ]),
    el('section', {}, [
      el('h3', { text: 'How the model prices it' }),
      el('dl', { class: 'kv' }, [
        el('dt', { text: 'TVL' }), el('dd', { html: moneyFull(row.tvl_usd) }),
        el('dt', { text: 'Category multiple' }), el('dd', { html: row.category_multiple.toFixed(2) + 'x <small>(' + multipleNote + ')</small>' }),
        el('dt', { text: '7-day TVL change' }), el('dd', { html: '<span class="' + ch.cls + '">' + ch.text + '</span> <small>→ growth ' + m.growthMult.toFixed(2) + 'x</small>' }),
        el('dt', { text: 'Age' }), el('dd', { html: ageText(row.age_days) + ' <small>→ maturity ' + m.maturity.toFixed(2) + 'x</small>' }),
        el('dt', { text: 'Chains' }), el('dd', { html: (row.chains || []).length + ' <small>→ breadth ' + m.breadth.toFixed(2) + 'x</small>' }),
        el('dt', { text: 'Implied value' }), el('dd', { html: moneyFull(row.implied_value_usd) }),
      ]),
      el('p', { class: 'note', text: 'Formula: TVL × category multiple × growth × maturity × breadth, capped at $8.00B.' }),
    ]),
    el('section', {}, [
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s, i) {
        return el('li', {}, [
          el('span', { class: 'n', text: String(i + 1) }),
          el('div', {}, [
            el('p', { text: s.text }),
            el('p', { class: 'cost', html: '<b>Cost:</b> ' + s.cost + ' · <b>Time:</b> ' + s.time }),
          ]),
        ]);
      })),
      el('p', { class: 'note', text: 'Never pay to claim an airdrop, and never connect a wallet that holds funds you cannot lose.' }),
    ]),
  ]);
}

function render() {
  readHash();
  var root = document.getElementById('board');
  root.setAttribute('aria-busy', 'false');
  while (root.firstChild) root.removeChild(root.firstChild);

  var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
  var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
  var top = DATA.rows.length > 0 ? DATA.rows[0] : null;

  var shell = el('div', { class: 'shell' }, [
    el('header', { class: 'top' }, [
      el('div', { class: 'brand' }, [el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })]),
      el('div', { class: 'top-meta' }, [
        el('span', { html: 'Snapshot <b>' + DATA.as_of + '</b>' }),
        el('span', { html: 'Model <b>' + DATA.model_version + '</b>' }),
        el('span', { html: 'Floor <b>' + money(DATA.floor_usd) + '</b>' }),
      ]),
    ]),
    el('div', { class: 'lede' }, [
      el('div', {}, [
        el('h1', { text: 'The token launch radar' }),
        el('p', { html: 'Every protocol with no token on record, ranked by what its token would be worth if the protocol\'s record stayed as it is. <b>' + DATA.watchlist_size + ' protocols</b> sit on the watchlist — at least ' + money(DATA.floor_usd) + ' of TVL and no token — and the early radar adds <b>' + DATA.early_size + ' more</b> the watchlist leaves out. Select any row for its model and its farm plan.' }),
      ]),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [el('span', { text: 'Protocols scanned' }), el('b', { text: String(DATA.protocols_scanned || 0) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'On the watchlist' }), el('b', { text: String(DATA.watchlist_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Board rows' }), el('b', { text: String(DATA.board_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Top implied' }), el('b', { text: top ? money(top.implied_value_usd) + ' · ' + top.name : '—' })]),
      ]),
    ]),
    el('section', { class: 'modelstrip' }, [
      el('div', {}, [
        el('h2', { text: 'How the model prices a token that does not exist yet' }),
        el('div', { class: 'formula', html: 'implied = TVL × <span class="hl">category multiple</span> × growth × maturity × breadth' }),
        el('p', { text: 'The category multiple is the market\'s own pricing: the median market-cap / TVL of the live-token protocols in the same category. Growth is the 7-day TVL change, maturity rises with the days tracked, breadth rises with the chains. Nothing is priced from a name.' }),
      ]),
      el('div', {}, [
        el('h2', { text: 'Largest categories by comparables' }),
        el('table', { class: 'multis' }, [
          el('thead', {}, [el('tr', {}, [el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Live' }), el('th', { class: 'num', text: 'Multiple' })])]),
          el('tbody', {}, DATA.multiples.slice(0, 6).map(function (m) {
            return el('tr', {}, [
              el('td', { text: m.category }),
              el('td', { class: 'num', text: String(m.comparables) }),
              el('td', { class: 'num', text: m.multiple.toFixed(2) + 'x' }),
            ]);
          })),
        ]),
      ]),
    ]),
    el('div', { class: 'controls' }, [
      el('div', { class: 'field' }, [
        el('label', { for: 'q', text: 'Search' }),
        (function () {
          var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
          search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
          return search;
        })(),
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'category', text: 'Category' }),
        (function () {
          var select = el('select', { id: 'category', 'aria-label': 'Filter by category' }, [
            el('option', { value: 'all', text: 'All categories' }),
          ].concat(categories.map(function (c) {
            return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null });
          })));
          select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
          return select;
        })(),
      ]),
      el('div', { class: 'field' }, [
        el('label', { for: 'chain', text: 'Chain' }),
        (function () {
          var select = el('select', { id: 'chain', 'aria-label': 'Filter by chain' }, [
            el('option', { value: 'all', text: 'All chains' }),
          ].concat(chains.map(function (c) {
            return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null });
          })));
          select.addEventListener('change', function () { state.chain = select.value; writeHash(); render(); });
          return select;
        })(),
      ]),
      el('div', { class: 'field' }, [
        el('span', { class: 'sub', text: 'View' }),
        el('div', { class: 'tabs' }, [
          el('button', { type: 'button', 'aria-pressed': state.tab === 'board' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'board'; writeHash(); render(); } }),
          el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } }),
          el('button', { type: 'button', 'aria-pressed': state.tab === 'multiples' ? 'true' : 'false', text: 'Comparables', onclick: function () { state.tab = 'multiples'; writeHash(); render(); } }),
        ]),
      ]),
      el('span', { class: 'count', text: state.tab === 'board' ? filteredRows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : DATA.multiples.length + ' categories priced' }),
    ]),
  ]);

  if (state.tab === 'board') shell.appendChild(renderBoard(sortedRows(filteredRows())));
  else if (state.tab === 'live') shell.appendChild(renderLive());
  else shell.appendChild(renderMultiples());

  shell.appendChild(el('footer', { class: 'foot' }, [
    el('p', { html: '<b>Method.</b> Implied value is a model built from the snapshot alone: TVL, the category\'s live-token multiple, 7-day growth, age and chain breadth. It is not a prediction that a token will be issued, or when.' }),
    el('p', { html: '<b>Honesty.</b> "No token recorded" means DefiLlama\'s record carries none — not proof the protocol has none. A protocol on this board may still have a token its record does not carry.' }),
    el('p', { html: '<b>Data.</b> Snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · ' + DATA.model_version + ' model.' }),
  ]));

  root.appendChild(shell);
  var detail = renderDetail();
  if (detail) root.appendChild(detail);
}

window.addEventListener('hashchange', render);
render();
