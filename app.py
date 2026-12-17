import hmac
import os
import random
import threading

from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit

from sheet_players import fetch_players

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY") or os.urandom(32)
socketio = SocketIO(app, async_mode="threading")

SHEET_URL = os.getenv("SHEET_URL", "")
# When set, only people who enter this PIN can call players or reset.
HOST_PIN = os.getenv("HOST_PIN", "")

# The auction lives in memory, so the app must run as a single process.
lock = threading.Lock()
player_queue = []
current_index = -1  # -1 means no player has been called yet
load_error = None
hosts = set()


def load_and_shuffle_players():
    """Read the players with Status "Auction" from the sheet and shuffle them.

    If the sheet can't be read, the last list that loaded is kept.
    """
    global player_queue, current_index, load_error
    try:
        players = fetch_players(SHEET_URL)
        load_error = None if players else "No players with Status 'Auction' found in the sheet."
        player_queue = players
        print(f"Loaded {len(players)} players", flush=True)
    except Exception as e:
        load_error = "Could not read the Google Sheet. Press Reset to try again."
        print(f"Error loading players: {e}", flush=True)
    random.SystemRandom().shuffle(player_queue)
    current_index = -1


def auction_state():
    total = len(player_queue)
    called = min(current_index + 1, total)
    return {
        "player": player_queue[current_index] if 0 <= current_index < total else None,
        "called": called,
        "remaining": total - called,
        "total": total,
        "complete": total > 0 and current_index >= total,
        "can_go_back": current_index > 0,
        "error": load_error,
    }


def is_host():
    return not HOST_PIN or request.sid in hosts


@app.route("/")
def index():
    return render_template("index.html")


@socketio.on("connect")
def handle_connect():
    """Show a new visitor the player who is being auctioned right now"""
    emit("host_status", {"is_host": is_host()})
    with lock:
        emit("auction_state", auction_state())


@socketio.on("disconnect")
def handle_disconnect(*_):
    hosts.discard(request.sid)


@socketio.on("host_login")
def handle_host_login(pin):
    if HOST_PIN and hmac.compare_digest(str(pin).encode(), HOST_PIN.encode()):
        hosts.add(request.sid)
        emit("host_status", {"is_host": True})
    else:
        socketio.sleep(1)  # slows down guessing
        emit("host_status", {"is_host": False, "wrong_pin": True})


@socketio.on("next_player")
def handle_next_player():
    global current_index
    if not is_host():
        return
    with lock:
        if current_index == -1:
            # Pick up any sheet edits made since the app started
            load_and_shuffle_players()
        if player_queue and current_index < len(player_queue):
            current_index += 1
        emit("auction_state", auction_state(), broadcast=True)


@socketio.on("back_player")
def handle_back_player():
    global current_index
    if not is_host():
        return
    with lock:
        if current_index > 0:
            current_index -= 1
        emit("auction_state", auction_state(), broadcast=True)


@socketio.on("reset_auction")
def handle_reset():
    """Re-read the sheet, reshuffle and start again"""
    if not is_host():
        return
    with lock:
        load_and_shuffle_players()
        emit("auction_state", auction_state(), broadcast=True)


load_and_shuffle_players()

if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    socketio.run(app, host="0.0.0.0", port=port, allow_unsafe_werkzeug=True)
