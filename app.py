import csv
import hmac
import io
import os
import random
import threading

from flask import Flask, Response, render_template, request
from flask_socketio import SocketIO, emit

import league
from sheet_players import fetch_players

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY") or os.urandom(32)
socketio = SocketIO(app, async_mode="threading")

SHEET_URL = os.getenv("SHEET_URL", "")
# Only people who enter this PIN can change anything: call players,
# record results, re-auction or reset. Everyone else only watches.
HOST_PIN = "0710"

# The auction lives in memory, so the app must run as a single process.
lock = threading.Lock()
state = league.new_state()
loaded = False  # the player list is read from the sheet on first use
load_error = None
hosts = set()
players = set()  # screens that chose "I'm a Player": always read-only


def shuffled(players):
    players = list(players)
    random.SystemRandom().shuffle(players)
    return players


def read_sheet():
    """(players up for auction without the retained ones, nationalities). None if unreadable."""
    global load_error
    try:
        found, nationality = fetch_players(SHEET_URL)
        players = [p for p in found if league.key(p["name"]) not in league.RETAINED_KEYS]
    except Exception as e:
        load_error = "Could not read the Google Sheet. Press Reset to try again."
        print(f"Error loading players: {e}", flush=True)
        return None
    load_error = None if players else "No players with Status 'Auction' found in the sheet."
    return shuffled(players), nationality


def ensure_loaded():
    global state, loaded
    if not loaded:
        loaded = True
        state = league.new_state(*(read_sheet() or ([], {})))


def auction_state():
    queue, index = state["queue"], state["index"]
    total = len(queue)
    called = min(index + 1, total)
    player = queue[index] if 0 <= index < total else None
    result = None
    if player:
        k = league.key(player["name"])
        mark = league.mark(state, k)
        sale = state["sold"].get(k)
        if mark:
            result = {"mark": mark, "team": sale and sale["team"],
                      "price": sale and sale["price"] / 10}
        player = {**player, "key": k, "uncapped": k in league.UNCAPPED}
    return {
        "player": player,
        "result": result,
        "round": state["round"],
        "called": called,
        "remaining": total - called,
        "total": total,
        "complete": total > 0 and index >= total,
        "can_go_back": index > 0,
        "error": load_error,
        "unauctioned": league.unauctioned(state),
        **league.summary(state),
    }


def is_host():
    if request.sid in players:
        return False
    return not HOST_PIN or request.sid in hosts


def publish():
    socketio.emit("auction_state", auction_state())


@app.route("/")
def index():
    return render_template("index.html")


def csv_safe(value):
    """Stops spreadsheet apps from running a cell that starts like a formula."""
    text = str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@") else value


@app.route("/results.csv")
def results_csv():
    with lock:
        ensure_loaded()
        rows = league.result_rows(state)
    out = io.StringIO()
    csv.writer(out).writerows([rows[0]] + [[csv_safe(c) for c in r] for r in rows[1:]])
    return Response("\ufeff" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=ipl-auction-results.csv"})


@socketio.on("connect")
def handle_connect():
    emit("host_status", {"is_host": is_host()})
    with lock:
        ensure_loaded()
        emit("auction_state", auction_state())


@socketio.on("disconnect")
def handle_disconnect(*_):
    hosts.discard(request.sid)
    players.discard(request.sid)


@socketio.on("player_mode")
def handle_player_mode():
    """This screen only watches: no changes allowed from it."""
    hosts.discard(request.sid)
    players.add(request.sid)
    emit("host_status", {"is_host": False})


@socketio.on("host_login")
def handle_host_login(pin):
    if HOST_PIN and hmac.compare_digest(str(pin).encode(), HOST_PIN.encode()):
        players.discard(request.sid)
        hosts.add(request.sid)
        emit("host_status", {"is_host": True})
    else:
        socketio.sleep(1)  # slows down guessing
        emit("host_status", {"is_host": False, "wrong_pin": True})


@socketio.on("record")
def handle_record(data):
    """Returns an error message to the sender, or None"""
    if not is_host():
        return "Only the auctioneer can record results."
    with lock:
        ensure_loaded()
        data = data if isinstance(data, dict) else {}
        error = league.record(state, str(data.get("key")), data.get("team"),
                              data.get("price"), data.get("prev"))
        if not error:
            publish()
        return error


@socketio.on("next_player")
def handle_next_player():
    global state
    if not is_host():
        return
    with lock:
        ensure_loaded()
        queue, i = state["queue"], state["index"]
        if i == -1 and state["round"] == 1 and not (state["sold"] or state["unsold"]):
            # Pick up any sheet edits made since the app started
            fresh = read_sheet()
            if fresh is not None:
                state = league.new_state(*fresh)
            queue = state["queue"]
        if 0 <= i < len(queue) and not league.mark(state, league.key(queue[i]["name"])):
            return  # the current player still needs a result
        if queue and i < len(queue):
            state["index"] += 1
        publish()


@socketio.on("back_player")
def handle_back_player():
    if not is_host():
        return
    with lock:
        ensure_loaded()
        if state["index"] > 0:
            state["index"] -= 1
            publish()


@socketio.on("reauction")
def handle_reauction(keys):
    """After a full round, call the chosen unsold players again"""
    if not is_host():
        return
    with lock:
        ensure_loaded()
        if state["index"] < len(state["queue"]):
            return
        chosen = [{f: u[f] for f in ("name", "role", "base_price", "overseas")}
                  for k, u in state["unsold"].items() if k in keys]
        if chosen:
            state.update(queue=shuffled(chosen), index=-1, round=state["round"] + 1)
            publish()


@socketio.on("reset_auction")
def handle_reset():
    """Re-read the sheet, clear all results and start again"""
    global state
    if not is_host():
        return
    with lock:
        ensure_loaded()
        fresh = read_sheet()
        if fresh is not None:
            state = league.new_state(*fresh)
        publish()


with lock:
    ensure_loaded()

if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    socketio.run(app, host="0.0.0.0", port=port, allow_unsafe_werkzeug=True)