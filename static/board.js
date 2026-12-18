/* Recording sales, squads and unsold players. Uses el, make, socket and layout from app.js */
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
const filters = { sort: 'default', role: 'all', source: 'all' };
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
        chips('Squad', SOURCES, 'source'));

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

function playerItem(p, { kind, label, amount, amountLabel, change, pick }) {
    const item = make('li', `p ${kind}`);
    if (pick) item.append(pick);

    const main = make('div', 'p-main');
    main.append(make('span', 'p-name', p.name));
    const meta = make('div', 'p-meta');
    meta.append(tag(p.role || 'Role not set', 'role-tag'), tag(label, kind));
    if (change) meta.append(change);
    main.append(meta);

    const price = make('div', 'amount');
    price.append(make('small', '', amountLabel), amount);
    item.append(main, price);
    return item;
}

function squadCard(t) {
    const retained = t.squad.filter(p => p.retained).length;
    const card = make('section', 'team-card');
    const head = make('header', 'team-head');
    const purse = make('p', 'purse');
    purse.append(make('small', '', 'Purse left'), cr(t.left));
    head.append(make('h2', '', t.name), purse);
    card.append(head, make('p', 'counts',
        `${t.squad.length} players: ${retained} retained, ${t.squad.length - retained} bought`));

    const shown = sortPlayers(t.squad.filter(passesFilters));
    if (!shown.length) {
        card.append(make('p', 'empty', 'No players match these filters.'));
        return card;
    }
    const list = make('ul', 'plist');
    for (const p of shown) {
        list.append(playerItem(p, {
            kind: p.retained ? 'retained' : 'bought',
            label: p.retained ? 'Retained' : 'Auction buy',
            amount: cr(p.price),
            amountLabel: p.retained ? 'Retained at' : 'Sold for',
            change: p.retained ? null : changeButton(p, p.mark),
        }));
    }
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
    for (const u of latest.unsold) {
        let pick = null;
        if (canPick) {
            pick = make('input');
            pick.type = 'checkbox';
            pick.checked = picked.has(u.key);
            pick.setAttribute('aria-label', `Re-auction ${u.name}`);
            pick.onchange = () => pick.checked ? picked.add(u.key) : picked.delete(u.key);
        }
        list.append(playerItem(u, {
            kind: 'unsold',
            label: 'Unsold',
            amount: u.base_price ? cr(u.base_price) : 'Not set',
            amountLabel: 'Base price',
            change: changeButton(u, u.mark),
            pick,
        }));
    }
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
