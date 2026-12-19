const socket = io();
const el = id => document.getElementById(id);
const ART = {
    'batter': ['bat'],
    'bowler': ['ball'],
    'all-rounder': ['bat', 'ball'],
    'wicket-keeper': ['stumps'],
    'none': [],
};

let hostPin = null;   // kept so a dropped connection logs back in by itself
let triedPin = null;
let playerMode = false;  // chose "I'm a Player": this screen only watches
let shown = null;     // what the stage is showing, to spot real changes

/* ---------- Server messages ---------- */

socket.on('connect', () => {
    if (hostPin) socket.emit('host_login', hostPin);
    else if (playerMode) socket.emit('player_mode');
});

socket.on('disconnect', () => {
    el('stats').textContent = 'Connection lost. Reconnecting…';
});

socket.on('host_status', data => {
    // While a saved PIN is logging back in, the first status still says "not host"
    el('controls').hidden = !data.is_host;
    el('who').hidden = data.is_host;
    if (data.is_host) {
        hostPin = triedPin || hostPin;
        playerMode = false;
    } else if (data.wrong_pin) {
        hostPin = triedPin = null;
        hostLogin('That PIN is wrong. Try again.');
    }
    el('playerLink').hidden = playerMode;
    el('viewing').hidden = !playerMode;
    layout();
});

socket.on('auction_state', data => {
    el('stats').textContent = data.total === 0 ? 'No players loaded'
        : data.called === 0 ? `${data.total} players`
        : `${data.remaining} of ${data.total} left`;
    el('error').textContent = data.error || '';
    el('error').hidden = !data.error;
    el('nextBtn').disabled = data.complete;
    el('backBtn').disabled = !data.can_go_back;
    showProgress(data.called, data.total);
    showScene(data);
});

/* ---------- Stage ---------- */

function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function auctioneer(file) {
    const img = make('img', 'auctioneer');
    img.src = `/static/${file}`;
    img.alt = '';
    return img;
}

/* Photos shown beside the base price for some players, instead of the auctioneer.
   Keyed like the server's player keys: lowercase letters only. Files are in static/faces. */
const FACES = {
    ruturajgaikwad: ['stee.jpg'],
    marcusstoinis: ['aaku.jpg'],
    prithvishaw: ['sidd.jpg'],
    klrahul: ['stee.jpg', 'sidd.jpg'],
};

function offerPhotos(player) {
    const faces = FACES[player.name.toLowerCase().replace(/[^a-z]/g, '')];
    if (!faces) return [auctioneer('auctioneer-small.jpg')];
    const group = make('div', 'faces');
    group.append(...faces.map(file => auctioneer(`faces/${file}`)));
    return [group];
}

function planeIcon() {
    const icon = make('span', 'plane-wrap');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg class="plane" viewBox="0 0 24 24"><use href="#plane"/></svg>';
    return icon;
}

function capIcon() {
    const icon = make('span', 'cap-wrap');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg class="cap" viewBox="0 0 24 24"><use href="#cap"/></svg>';
    return icon;
}

function overseasBadge() {
    const badge = make('p', 'overseas-badge');
    badge.append(planeIcon(), make('span', '', 'Overseas'));
    return badge;
}

function uncappedBadge() {
    const badge = make('p', 'overseas-badge uncapped-badge');
    badge.append(capIcon(), make('span', '', 'Uncapped'));
    return badge;
}

function roleKey(role) {
    const key = (role || '').trim().toLowerCase().replace(/[\s-]+/g, '-');
    return key in ART ? key : 'none';
}

function buildScene(data) {
    const player = data.player;
    const role = player ? roleKey(player.role) : 'none';
    const scene = make('section', 'scene');
    scene.dataset.role = role;

    const art = make('div', 'art');
    art.setAttribute('aria-hidden', 'true');
    for (const shape of ART[role]) {
        art.insertAdjacentHTML('beforeend', `<svg class="${shape}"><use href="#${shape}"/></svg>`);
    }

    if (!player) {
        const photo = make('figure', 'photo');
        photo.append(auctioneer('auctioneer.jpg'));
        art.append(photo);
    }

    const copy = make('div', 'copy');
    const name = make('h2', 'name');
    const lines = player ? nameLines(player.name)
        : data.complete ? ['That’s', 'everyone']
        : ['Starting', 'soon'];
    lines.forEach((line, i) => {
        if (i) name.append(' ');
        name.append(make('span', '', line));
    });

    if (player) {
        if (player.role) copy.append(make('p', 'role', player.role));
        if (player.overseas || player.uncapped) {
            const badges = make('div', 'badges');
            if (player.overseas) badges.append(overseasBadge());
            if (player.uncapped) badges.append(uncappedBadge());
            copy.append(badges);
        }
        const price = make('p', 'price');
        price.append(make('small', '', 'Base price'),
                     player.base_price ? `₹${player.base_price} Cr` : 'Not set');
        const offer = make('div', 'offer');
        offer.append(...offerPhotos(player), price);
        copy.append(name, offer);
    } else {
        copy.append(name, make('p', 'note', data.complete
            ? `All ${data.total} players have been called.`
            : 'Keep this page open. Players appear here when the host calls them.'));
    }
    scene.append(art, copy);
    return scene;
}

/* First names and initials share a line, the surname gets its own */
function nameLines(name) {
    const words = name.trim().split(/\s+/);
    if (words.length < 3) return words;
    const last = words.pop();
    return [words.join(' '), last];
}

function showScene(data) {
    const key = JSON.stringify([data.player, data.called, data.complete, data.total]);
    if (key === shown) return;
    const firstLoad = shown === null;
    shown = key;

    const stage = el('stage');
    const scene = buildScene(data);
    stage.append(scene);
    document.body.dataset.role = scene.dataset.role;
    layout();

    const removeOld = () => {
        while (stage.firstChild !== scene && scene.parentNode) stage.firstChild.remove();
    };
    if (firstLoad || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        removeOld();
    } else {
        scene.classList.add('arriving');
        scene.addEventListener('animationend', () => {
            scene.classList.remove('arriving');
            removeOld();
        }, { once: true });
    }
    if (data.player) {
        const { name, role, base_price, overseas, uncapped } = data.player;
        el('announce').textContent =
            `${name}, ${role}, ${overseas ? 'overseas, ' : ''}${uncapped ? 'uncapped, ' : ''}base price ${base_price ? base_price + ' crore' : 'not set'}`;
    }
}

/* Make the name as large as the space allows */
function layout() {
    const bottom = document.querySelector('.bottom').offsetHeight;
    el('stage').style.setProperty('--bottom-space', `${bottom + 16}px`);
    for (const scene of el('stage').children) {
        const copy = scene.querySelector('.copy');
        const name = scene.querySelector('.name');
        const style = getComputedStyle(scene);
        const tall = matchMedia('(max-aspect-ratio: 4/5)').matches;
        const height = (scene.clientHeight - parseFloat(style.paddingTop)
            - parseFloat(style.paddingBottom)) * (tall ? 0.62 : 1);
        let low = 28, high = 420;
        while (high - low > 1) {
            const size = (low + high) / 2;
            name.style.fontSize = `${size}px`;
            const widest = Math.max(...[...name.children].map(line => line.offsetWidth));
            if (widest <= copy.clientWidth && copy.offsetHeight <= height) low = size;
            else high = size;
        }
        name.style.fontSize = `${low}px`;
    }
}
addEventListener('resize', layout);
document.fonts.ready.then(layout);

function showProgress(called, total) {
    const bar = el('progress');
    if (bar.children.length !== total) {
        bar.replaceChildren(...Array.from({ length: total }, () => make('i')));
    }
    [...bar.children].forEach((tick, i) => tick.classList.toggle('called', i < called));
}

/* ---------- Host controls ---------- */

function ask({ title, text, ok, pin = false }) {
    const dialog = el('dialog');
    if (dialog.open) return Promise.resolve(null);
    el('dialogTitle').textContent = title;
    el('dialogText').textContent = text;
    el('dialogOk').textContent = ok;
    el('pin').hidden = !pin;
    el('pin').value = '';
    dialog.returnValue = '';
    dialog.showModal();
    (pin ? el('pin') : el('dialogOk')).focus();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => {
            resolve(dialog.returnValue === 'ok' ? (pin ? el('pin').value : true) : null);
        }, { once: true });
    });
}
el('dialogCancel').onclick = () => el('dialog').close();

async function hostLogin(text) {
    const pin = await ask({ title: 'Host PIN', text, ok: 'Continue', pin: true });
    if (pin) {
        triedPin = pin;
        socket.emit('host_login', pin);
    }
}
el('hostLink').onclick = () => hostLogin('Enter it to call players from this screen.');
el('playerLink').onclick = () => {
    playerMode = true;
    socket.emit('player_mode');
};

el('nextBtn').onclick = async () => {
    if (await ask({ title: 'Call the next player?', text: 'Everyone watching will see them right away.', ok: 'Next player' })) {
        socket.emit('next_player');
    }
};
el('backBtn').onclick = async () => {
    if (await ask({ title: 'Go back one player?', text: 'Everyone’s screen goes back too.', ok: 'Go back' })) {
        socket.emit('back_player');
    }
};
el('resetBtn').onclick = async () => {
    if (await ask({ title: 'Start over?', text: 'This re-reads the Google Sheet, reshuffles all players and erases every sale and unsold mark, for everyone.', ok: 'Reset auction' })) {
        socket.emit('reset_auction');
    }
};