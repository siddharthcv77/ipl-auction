# IPL Auction

Calls players in random order on every connected screen at once. The players
come from a Google Sheet: every row with Status "Auction", in any tab, is in the auction.
Cell colours are ignored.

## Settings (environment variables)

| Name | Meaning |
|---|---|
| `SHEET_URL` | Link to the Google Sheet. Share it as "Anyone with the link: Viewer". |
| `HOST_PIN` | PIN for the person running the auction. Everyone else only watches. If unset, anyone can control it. |

## Run it locally

    pip install -r requirements.txt
    SHEET_URL="https://docs.google.com/spreadsheets/d/..." HOST_PIN=1234 python app.py

Then open http://localhost:5000.

## Good to know

- The sheet is read on the first "Next Player" and on every "Reset Auction".
  Edits made in between don't change a running auction.
- Progress and results are saved to the sheet, so a restart resumes where it was.
- Teams and retentions are set in `league.py`.
- Run only one worker process; two would each run their own auction.

## Saving results (one-time setup)

1. In the Google Sheet, open Extensions > Apps Script and paste in `apps_script.gs`.
2. Change `KEY` to a long random password and save.
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Authorise it.
4. Set `SCRIPT_URL` to the web app link (ends in `/exec`) and `SCRIPT_KEY` to the password.

Results appear in the "Auction Results" tab. Don't edit the "_state" tab.
