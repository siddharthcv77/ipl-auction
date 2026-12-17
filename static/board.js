/* Recording sales, squads and unsold players. Uses el, make and socket from app.js */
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

function row(p, note, extra) {
    const item = make('li');
    const info = make('span', 'who', p.name);
    info.append(make('small', '', p.role || 'Role not set'));
    item.append(info, make('span', '', note));
    if (extra) item.append(extra);
    return item;
}

function showBoard() {
    const board = el('board');
    board.hidden = view === 'auction';
    for (const tab of el('tabs').children) tab.setAttribute('aria-pressed', tab.dataset.view === view);
    if (!latest || board.hidden) return;
    board.replaceChildren();
    if (view === 'squads') {
        for (const t of latest.teams) {
            const section = make('section');
            const list = make('ul');
            for (const p of t.squad) {
                list.append(row(p, cr(p.price) + (p.retained ? ', retained' : ''),
                                p.retained ? null : changeButton(p, p.mark)));
            }
            section.append(make('h2', '', t.name),
                           make('p', 'left', `${cr(t.left)} left, ${t.squad.length} players`), list);
            board.append(section);
        }
        return;
    }
    const section = make('section');
    const list = make('ul');
    const canPick = host && latest.complete;
    for (const u of latest.unsold) {
        const item = row(u, u.base_price ? `Base ${cr(u.base_price)}` : '', changeButton(u, u.mark));
        if (canPick) {
            const box = make('input');
            box.type = 'checkbox';
            box.checked = picked.has(u.key);
            box.setAttribute('aria-label', `Re-auction ${u.name}`);
            box.onchange = () => box.checked ? picked.add(u.key) : picked.delete(u.key);
            item.prepend(box);
        }
        list.append(item);
    }
    section.append(make('h2', '', `Unsold (${latest.unsold.length})`), list);
    if (!latest.unsold.length) section.append(make('p', '', 'No unsold players.'));
    else if (canPick) {
        const again = make('button', 'solid', 'Re-auction ticked players');
        again.onclick = () => {
            if (!picked.size) return;
            socket.emit('reauction', [...picked]);
            picked.clear();
            view = 'auction';
            showBoard();
        };
        section.append(again);
    } else section.append(make('p', '', 'The host can re-auction these once the round is over.'));
    board.append(section);
}

socket.on('auction_state', data => {
    latest = data;
    if (data.round > 1) el('stats').textContent += ' (re-auction)';
    if (data.player && !data.result) el('nextBtn').disabled = true;
    showSale();
    showBoard();
    layout();
});
socket.on('host_status', data => { host = data.is_host; showBoard(); });
socket.on('save_status', warning => {
    el('saveWarning').textContent = warning || '';
    el('saveWarning').hidden = !warning;
    layout();
});
for (const tab of el('tabs').children) {
    tab.onclick = () => { view = tab.dataset.view; showBoard(); };
}
