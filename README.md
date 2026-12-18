# IPL Auction

Calls players in random order on every connected screen at once. The players
come from a Google Sheet: every row with Status "Auction", in any tab, is in the auction.
Cell colours are ignored.

## Settings (environment variables)

| Name | Meaning |
|---|---|
| `SHEET_URL` | Link to the Google Sheet. Share it as "Anyone with the link: Viewer". |

The host PIN is **0710**, set as `HOST_PIN` in `app.py`. Only the person who enters it can
call players, record results, re-auction or reset. Everyone else, including anyone who picks
"I'm a Player", only watches.

## Run it locally

    pip install -r requirements.txt
    SHEET_URL="https://docs.google.com/spreadsheets/d/..." python app.py

Then open http://localhost:5000.

## Good to know

- The sheet is read on the first "Next Player" and on every "Reset Auction".
  Edits made in between don't change a running auction.
- Results live in the running app only. A restart or redeploy starts the auction over, so use
  **Download CSV** (Squads or Unsold tab, or `/results.csv`) to keep a copy.
- Teams and retentions are set in `league.py`.
- Run only one worker process; two would each run their own auction.
