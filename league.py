"""Teams and auction results."""
import re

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


# Squad rules. Retained players count too.
QUOTA = {"squad": 16, "keeper_batter": 5, "all_rounder": 2, "bowler": 4, "max_overseas": 4}


def key(name):
    return re.sub(r"[^a-z]", "", name.lower())


RETAINED_KEYS = {key(p[0]) for squad in RETAINED.values() for p in squad}
RETAINED_KEYS |= {"saisudharsan", "vaibhavsuryavanshi"}  # other spellings
# Used only if the sheet has no Nationality for a retained player
RETAINED_OVERSEAS = {key(n) for n in ("Jos Buttler", "Rashid Khan", "Heinrich Klaasen")}


def new_state(players=(), nationality=None):
    """nationality: {player name: is overseas} from the sheet, for retained players."""
    nat = {key(n): o for n, o in (nationality or {}).items()}
    return {"queue": list(players), "index": -1, "round": 1, "sold": {}, "unsold": {}, "nat": nat}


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
    info = {"name": player["name"], "role": player["role"], "base_price": base,
            "overseas": bool(player.get("overseas"))}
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
        squad = [{"name": n, "role": r, "price": v / 10, "retained": True,
                  "overseas": state["nat"].get(key(n), key(n) in RETAINED_OVERSEAS)}
                 for n, r, v in kept]
        squad += [{"name": s["name"], "role": s["role"], "price": s["price"] / 10,
                   "overseas": s.get("overseas", False), "key": k, "mark": mark(state, k)}
                  for k, s in state["sold"].items() if s["team"] == team]
        teams.append({"name": team, "left": left(state, team) / 10, "squad": squad})
    unsold = [{**u, "key": k, "mark": mark(state, k)} for k, u in state["unsold"].items()]
    return {"teams": teams, "unsold": unsold, "quota": QUOTA}


def result_rows(state):
    """Rows for the downloadable results file."""
    rows = [["Team", "Player", "Role", "Type", "Nationality", "Price (Cr)", "Purse left (Cr)"]]
    snapshot = summary(state)
    for t in snapshot["teams"]:
        for p in t["squad"]:
            rows.append([t["name"], p["name"], p["role"],
                         "Retained" if p.get("retained") else "Auction",
                         "Overseas" if p.get("overseas") else "Indian", p["price"], t["left"]])
    for u in snapshot["unsold"]:
        rows.append(["Unsold", u["name"], u["role"], "Unsold",
                     "Overseas" if u.get("overseas") else "Indian", "", ""])
    return rows