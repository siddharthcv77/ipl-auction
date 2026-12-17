"""Teams, auction results, and saving them to the Google Sheet."""
import copy, os, re, threading, time
import requests

PURSE = 800  # all money is in tenths of a crore, so there are no float errors
B, W, BT, AR = "Bowler", "Wicket Keeper", "Batter", "All Rounder"
RETAINED = {
    "Varada": [("Vaibhav Sooryavanshi", BT, 90), ("Ishan Kishan", W, 80), ("Rashid Khan", B, 20)],
    "Sriraam": [("Shreyas Iyer", BT, 60), ("Priyansh Arya", BT, 50)],
    "Aakash": [("Shubman Gill", BT, 100), ("Prabhsimran Singh", W, 38), ("Dhruv Jurel", W, 20)],
    "Sai": [("Jos Buttler", W, 50), ("Sai Sudharshan", BT, 95), ("Abhishek Sharma", AR, 115)],
    "Siddharth": [("Virat Kohli", BT, 135), ("Sanju Samson", W, 65), ("Krunal Pandya", AR, 28)],
    "Mathan": [("Bhuvneshwar Kumar", B, 40), ("Rajat Patidar", BT, 60), ("Heinrich Klaasen", W, 28)],
}


def key(name):
    return re.sub(r"[^a-z]", "", name.lower())


RETAINED_KEYS = {key(p[0]) for squad in RETAINED.values() for p in squad}
RETAINED_KEYS |= {"saisudharsan", "vaibhavsuryavanshi"}  # other spellings


def new_state(players=()):
    return {"queue": list(players), "index": -1, "round": 1, "sold": {}, "unsold": {}}


def left(state, team):
    spent = sum(p[2] for p in RETAINED[team])
    spent += sum(s["price"] for s in state["sold"].values() if s["team"] == team)
    return PURSE - spent


def mark(state, k):
    """Short description of a player's result, to spot two people editing at once."""
    if k in state["sold"]:
        s = state["sold"][k]
        return f"{s['team']}:{s['price']}"
    if k in state["unsold"] and state["unsold"][k]["round"] == state["round"]:
        return "unsold"
    return ""


def record(state, k, team, price, prev):
    """Sell to a team, or mark unsold when team is None. Returns an error or None."""
    queue, i = state["queue"], state["index"]
    player = next((p for p in queue[:i + 1] if key(p["name"]) == k), None)
    pending = any(key(p["name"]) == k for p in queue[i + 1:])
    old = state["sold"].get(k) or state["unsold"].get(k)
    player = player or (None if pending else old)
    if not player:
        return "That player hasn't been called."
    if prev != mark(state, k):
        return "Someone else just updated this player. Check the result and try again."
    base = player["base_price"]
    info = {"name": player["name"], "role": player["role"], "base_price": base}
    if team is None:
        state["sold"].pop(k, None)
        state["unsold"][k] = {**info, "round": state["round"]}
        return None
    if team not in RETAINED:
        return "Pick a team."
    if not re.fullmatch(r"\d{1,3}(\.\d)?", str(price)):
        return "Enter a price with at most 1 decimal place."
    tenths = round(float(price) * 10)
    if tenths <= 0 or (base and tenths < round(float(base) * 10)):
        return f"The price can't be below the base price of ₹{base or 0.1} Cr."
    available = left(state, team)
    if old and old.get("team") == team:
        available += old["price"]
    if tenths > available:
        return f"{team} only has ₹{available / 10:g} Cr left."
    state["unsold"].pop(k, None)
    state["sold"][k] = {**info, "team": team, "price": tenths}
    return None


def summary(state):
    teams = []
    for team, kept in RETAINED.items():
        squad = [{"name": n, "role": r, "price": v / 10, "retained": True} for n, r, v in kept]
        squad += [{"name": s["name"], "role": s["role"], "price": s["price"] / 10,
                   "key": k, "mark": mark(state, k)}
                  for k, s in state["sold"].items() if s["team"] == team]
        teams.append({"name": team, "left": left(state, team) / 10, "squad": squad})
    unsold = [{**u, "key": k, "mark": mark(state, k)} for k, u in state["unsold"].items()]
    return {"teams": teams, "unsold": unsold}


class Store:
    """Saves through the Apps Script in apps_script.gs, in the background."""

    def __init__(self, on_status):
        self.url = os.getenv("SCRIPT_URL", "")
        self.secret = os.getenv("SCRIPT_KEY", "")
        self.warning = None if self.url else "Results are not being saved: SCRIPT_URL is not set."
        self.on_status = on_status
        self.latest = None
        self.dirty = threading.Event()
        if self.url:
            threading.Thread(target=self._run, daemon=True).start()

    def load(self):
        if not self.url:
            return {}
        response = requests.get(self.url, params={"key": self.secret}, timeout=30)
        response.raise_for_status()
        return response.json()["state"]

    def save(self, state):
        if self.url:
            self.latest = copy.deepcopy(state)
            self.dirty.set()

    def _run(self):
        while True:
            self.dirty.wait()
            self.dirty.clear()
            state = self.latest
            rows = [["Team", "Player", "Role", "Price (Cr)", "Purse left (Cr)"]]
            for t in summary(state)["teams"]:
                rows += [[t["name"], p["name"], p["role"], p["price"], t["left"]] for p in t["squad"]]
            rows += [["Unsold", u["name"], u["role"], "", ""] for u in state["unsold"].values()]
            try:
                response = requests.post(self.url, timeout=30,
                                         json={"key": self.secret, "state": state, "rows": rows})
                response.raise_for_status()
                if not response.json().get("ok"):
                    raise ValueError("Script refused the save")
                warning = None
            except Exception as e:
                print(f"Save failed: {e}", flush=True)
                warning = "Not saved to the Google Sheet yet. Retrying…"
                self.dirty.set()
            if warning != self.warning:
                self.warning = warning
                self.on_status(warning)
            if warning:
                time.sleep(5)
