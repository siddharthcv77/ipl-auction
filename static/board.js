/* Recording sales, squads and unsold players. Uses el, make, socket, layout and planeIcon from app.js */
let latest = null, host = false, view = 'auction', saleShown = '';
const picked = new Set();
const cr = n => `₹${n} Cr`;

function saleForm(player, prev, done) {
    const form = make('form', 'sale-form');
    const teams = make('div', 'teams');
    let team = null;
    const price = make('input');
    price.inputMode = 'decimal';
    price.placeholder = 'Price in Cr';
    price.setAttribute('aria-label', 'Price in crores');
    const sell = make('button', 'solid', 'Sold');
    const unsold = make('button', 'outline', 'Unsold');
    unsold.type = 'button';
    const error = make('p', 'error');
    error.hidden = true;
    for (const t of latest.teams) {
        const button = make('button', 'team');
        button.type = 'button';
        button.dataset.team = t.name;
        button.setAttribute('aria-pressed', 'false');
        button.append(make('span', '', t.name), make('small', '', `${cr(t.left)} left`));
        button.onclick = () => {
            team = t.name;
            for (const b of teams.children) b.setAttribute('aria-pressed', b === button);
            sell.textContent = `Sold to ${team}`;
        };
        teams.append(button);
    }
    const send = (to, amount) => {
        error.hidden = true;
        socket.emit('record', { key: player.key, team: to, price: amount, prev }, message => {
            if (!message) return done && done();
            error.textContent = message;
            error.hidden = false;
            layout();
        });
    };
    form.onsubmit = event => {
        event.preventDefault();
        if (team) return send(team, price.value.trim());
        error.textContent = 'Tap the name of the person who bought the player.';
        error.hidden = false;
        layout();
    };
    unsold.onclick = () => send(null, null);
    const row = make('div', 'price-row');
    row.append(price, sell, unsold);
    form.append(teams, row, error);
    return form;
}

function edit(player, prev) {
    const close = () => el('edit').close();
    const cancel = make('button', 'quiet', 'Cancel');
    cancel.onclick = close;
    el('edit').replaceChildren(make('h2', '', player.name), saleForm(player, prev, close), cancel);
    el('edit').showModal();
}

function changeButton(player, prev) {
    const button = make('button', 'quiet', 'Change');
    button.onclick = () => edit(player, prev);
    return button;
}

function showSale() {
    const { player, result, round } = latest;
    const signature = JSON.stringify([player, result, round]);
    const box = el('sale');
    if (signature !== saleShown) {
        saleShown = signature;
        box.replaceChildren();
        if (player && result) {
            const text = result.team ? `Sold to ${result.team} for ${cr(result.price)}` : 'Unsold';
            const line = make('p', 'result', text);
            line.append(changeButton(player, result.mark));
            box.append(line);
        } else if (player) {
            box.append(saleForm(player, ''));
        }
    } else {
        for (const t of latest.teams) {
            const small = box.querySelector(`[data-team="${t.name}"] small`);
            if (small) small.textContent = `${cr(t.left)} left`;
        }
    }
}

/* ---------- Squads and unsold board ---------- */

const ROLES = ['Batter', 'Wicket Keeper', 'All Rounder', 'Bowler'];
const SORTS = [
    ['default', 'Retained first'],
    ['price-desc', 'Price: high to low'],
    ['price-asc', 'Price: low to high'],
    ['role', 'Role'],
];
const SOURCES = [['all', 'All'], ['retained', 'Retained'], ['bought', 'Auction buys']];
const NATIONS = [['all', 'All'], ['overseas', 'Overseas'], ['indian', 'Indian']];
const filters = { sort: 'default', role: 'all', source: 'all', nat: 'all' };
let boardBody = null, filterBar = null;

const roleRank = role => {
    const i = ROLES.indexOf(role);
    return i < 0 ? ROLES.length : i;
};

function sortPlayers(list) {
    const compare = {
        'price-desc': (a, b) => b.price - a.price,
        'price-asc': (a, b) => a.price - b.price,
        'role': (a, b) => roleRank(a.role) - roleRank(b.role) || b.price - a.price,
    }[filters.sort];
    return compare ? [...list].sort(compare) : list;
}

function passesFilters(p) {
    if (filters.role !== 'all' && p.role !== filters.role) return false;
    if (filters.source === 'retained' && !p.retained) return false;
    if (filters.source === 'bought' && p.retained) return false;
    if (filters.nat === 'overseas' && !p.overseas) return false;
    if (filters.nat === 'indian' && p.overseas) return false;
    return true;
}

function chips(label, options, name) {
    const group = make('div', 'field');
    group.append(make('span', '', label));
    const list = make('div', 'chips');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', label);
    for (const [value, text] of options) {
        const chip = make('button', '', text);
        chip.type = 'button';
        chip.dataset.filter = name;
        chip.dataset.value = value;
        chip.onclick = () => { filters[name] = value; showBoard(); };
        list.append(chip);
    }
    group.append(list);
    return group;
}

function buildBoard() {
    const board = el('board');
    filterBar = make('div', 'filters');

    const sortField = make('label', 'field');
    sortField.append(make('span', '', 'Sort by'));
    const select = make('select');
    for (const [value, text] of SORTS) select.append(new Option(text, value));
    select.onchange = () => { filters.sort = select.value; showBoard(); };
    sortField.append(select);

    filterBar.append(sortField,
        chips('Role', [['all', 'All'], ...ROLES.map(r => [r, r])], 'role'),
        chips('Squad', SOURCES, 'source'),
        chips('Nationality', NATIONS, 'nat'));

    const download = make('a', 'download', 'Download CSV');
    download.href = '/results.csv';
    download.setAttribute('download', '');

    const bar = make('div', 'board-bar');
    bar.append(filterBar, download);
    boardBody = make('div', 'board-body');
    board.replaceChildren(bar, boardBody);
}

function tag(text, kind) {
    return make('span', `tag ${kind}`, text);
}

function playerItem(p, { kind, label, amount, amountLabel, change, pick, number }) {
    const item = make('li', `p ${kind}`);
    if (pick) item.append(pick);
    item.append(make('span', 'p-no', number));

    const main = make('div', 'p-main');
    main.append(make('span', 'p-name', p.name));
    const meta = make('div', 'p-meta');
    meta.append(tag(p.role || 'Role not set', 'role-tag'), tag(label, kind));
    if (p.overseas) {
        const flag = tag('', 'overseas-tag');
        flag.append(planeIcon(), 'Overseas');
        meta.append(flag);
    }
    if (change) meta.append(change);
    main.append(meta);

    const price = make('div', 'amount');
    price.append(make('small', '', amountLabel), amount);
    item.append(main, price);
    return item;
}

/* Which of the squad rules a role counts towards */
function roleGroup(role) {
    const r = (role || '').toLowerCase();
    if (/all.?round|^ar$/.test(r)) return 'all_rounder';
    if (/keeper|^wk$|bat/.test(r)) return 'keeper_batter';
    if (/bowl/.test(r)) return 'bowler';
    return '';
}

function quotaChecks(squad, q) {
    const inGroup = group => squad.filter(p => roleGroup(p.role) === group).length;
    return [
        { label: 'Keepers + Batters', rule: `min ${q.keeper_batter}`, have: inGroup('keeper_batter'), need: q.keeper_batter, type: 'min' },
        { label: 'All Rounders', rule: `min ${q.all_rounder}`, have: inGroup('all_rounder'), need: q.all_rounder, type: 'min' },
        { label: 'Bowlers', rule: `min ${q.bowler}`, have: inGroup('bowler'), need: q.bowler, type: 'min' },
        { label: 'Overseas', rule: `max ${q.max_overseas}`, have: squad.filter(p => p.overseas).length, need: q.max_overseas, type: 'max' },
        { label: 'Squad size', rule: `exactly ${q.squad}`, have: squad.length, need: q.squad, type: 'exact' },
    ].map(c => ({
        ...c,
        met: c.type === 'min' ? c.have >= c.need : c.type === 'max' ? c.have <= c.need : c.have === c.need,
        over: c.type !== 'min' && c.have > c.need,
    }));
}

function quotaPanel(squad, q) {
    const checks = quotaChecks(squad, q);
    const panel = make('div', 'quota');
    const title = make('p', 'quota-title');
    title.append(make('span', '', 'Quota'),
                 make('span', '', `${checks.filter(c => c.met).length} of ${checks.length} met`));
    panel.append(title);
    for (const c of checks) {
        const row = make('div', `q-row${c.met ? ' met' : ''}${c.over ? ' over' : ''}`);
        const label = make('span', 'q-label', c.label);
        label.append(make('small', '', c.rule));
        const bar = make('span', 'q-bar');
        const fill = make('i');
        fill.style.setProperty('--pct', `${Math.min(c.have / c.need, 1) * 100}%`);
        bar.append(fill);
        row.append(label, bar, make('span', 'q-val', `${c.have}/${c.need}${c.met ? ' ✓' : ''}`));
        panel.append(row);
    }
    return panel;
}

function squadCard(t) {
    const retained = t.squad.filter(p => p.retained).length;
    const card = make('section', 'team-card');
    const head = make('header', 'team-head');
    const purse = make('p', 'purse');
    purse.append(make('small', '', 'Purse left'), cr(t.left));
    const slotsLeft = latest.quota.squad - t.squad.length;
    const slots = make('p', `purse slots${slotsLeft < 0 ? ' over' : ''}`);
    slots.append(make('small', '', 'Slots left'), `${slotsLeft}/${latest.quota.squad}`);
    const stats = make('div', 'head-stats');
    stats.append(slots, purse);
    head.append(make('h2', '', t.name), stats);
    card.append(head, make('p', 'counts',
        `${t.squad.length} players: ${retained} retained, ${t.squad.length - retained} bought`),
        quotaPanel(t.squad, latest.quota));

    const shown = sortPlayers(t.squad.filter(passesFilters));
    if (!shown.length) {
        card.append(make('p', 'empty', 'No players match these filters.'));
        return card;
    }
    const list = make('ul', 'plist');
    shown.forEach((p, i) => {
        list.append(playerItem(p, {
            number: i + 1,
            kind: p.retained ? 'retained' : 'bought',
            label: p.retained ? 'Retained' : 'Auction buy',
            amount: cr(p.price),
            amountLabel: p.retained ? 'Retained at' : 'Sold for',
            change: p.retained ? null : changeButton(p, p.mark),
        }));
    });
    card.append(list);
    return card;
}

function unsoldCard() {
    const card = make('section', 'team-card wide');
    const canPick = host && latest.complete;
    card.append(make('h2', '', `Unsold (${latest.unsold.length})`));
    if (!latest.unsold.length) {
        card.append(make('p', 'empty', 'No unsold players.'));
        return card;
    }
    const list = make('ul', 'plist');
    latest.unsold.forEach((u, i) => {
        let pick = null;
        if (canPick) {
            pick = make('input');
            pick.type = 'checkbox';
            pick.checked = picked.has(u.key);
            pick.setAttribute('aria-label', `Re-auction ${u.name}`);
            pick.onchange = () => pick.checked ? picked.add(u.key) : picked.delete(u.key);
        }
        list.append(playerItem(u, {
            number: i + 1,
            kind: 'unsold',
            label: 'Unsold',
            amount: u.base_price ? cr(u.base_price) : 'Not set',
            amountLabel: 'Base price',
            change: changeButton(u, u.mark),
            pick,
        }));
    });
    card.append(list);
    if (canPick) {
        const again = make('button', 'solid again', 'Re-auction ticked players');
        again.onclick = () => {
            if (!picked.size) return;
            socket.emit('reauction', [...picked]);
            picked.clear();
            view = 'auction';
            showBoard();
        };
        card.append(again);
    } else {
        card.append(make('p', 'empty', 'The host can re-auction these once the round is over.'));
    }
    return card;
}

function showBoard() {
    const board = el('board');
    board.hidden = view === 'auction';
    document.body.classList.toggle('board-open', !board.hidden);
    for (const tab of el('tabs').children) tab.setAttribute('aria-pressed', tab.dataset.view === view);
    if (!latest || board.hidden) return;
    if (!boardBody) buildBoard();

    board.style.setProperty('--board-top', `${document.querySelector('.top').offsetHeight}px`);
    filterBar.hidden = view !== 'squads';
    filterBar.querySelector('select').value = filters.sort;
    for (const chip of filterBar.querySelectorAll('[data-filter]')) {
        chip.setAttribute('aria-pressed', filters[chip.dataset.filter] === chip.dataset.value);
    }
    boardBody.replaceChildren(...(view === 'squads' ? latest.teams.map(squadCard) : [unsoldCard()]));
}
addEventListener('resize', () => { if (!el('board').hidden) showBoard(); });
document.fonts.ready.then(() => { if (!el('board').hidden) showBoard(); });

socket.on('auction_state', data => {
    latest = data;
    if (data.round > 1) el('stats').textContent += ' (re-auction)';
    if (data.player && !data.result) el('nextBtn').disabled = true;
    showSale();
    showBoard();
    layout();
});
socket.on('host_status', data => { host = data.is_host; showBoard(); });
for (const tab of el('tabs').children) {
    tab.onclick = () => { view = tab.dataset.view; showBoard(); };
}