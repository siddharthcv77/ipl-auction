"""Reads the auction players from the Google Sheet.

A player is up for auction when their Status is "Auction", in any tab. Cell
colours are ignored. The "Nationality" column marks overseas players: anything
other than blank or "Indian" counts as overseas. It is read for every row (so
retained players get a nationality too), whatever the Status.

The sheet must be viewable by anyone with the link. It is downloaded as .xlsx
because that export has every tab and needs no Google API key.
"""

import io
import re

import openpyxl
import requests

ROLE_NAMES = {"ar": "All Rounder", "wk": "Wicket Keeper"}
NOT_OVERSEAS = {"", "indian", "india", "ind", "domestic", "no", "n", "false", "-", "na", "n/a"}


def export_url(sheet_url):
    match = re.search(r"/spreadsheets/d/([\w-]+)", sheet_url)
    if not match:
        raise ValueError("SHEET_URL is not a Google Sheets link")
    return f"https://docs.google.com/spreadsheets/d/{match.group(1)}/export?format=xlsx"


def fetch_players(sheet_url):
    response = requests.get(export_url(sheet_url), timeout=20)
    response.raise_for_status()
    if not response.content.startswith(b"PK"):
        raise ValueError("Google did not return a spreadsheet. Is the sheet shared "
                         "with 'Anyone with the link'?")
    return read_sheet(response.content)


def read_sheet(xlsx_bytes):
    """Returns (players up for auction, {player name: is overseas} for every row)."""
    book = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    players, nationality = [], {}
    for tab in book.worksheets:
        for header in _player_name_headers(tab):
            for row in _read_table(tab, header):
                nationality[row["name"]] = nationality.get(row["name"], False) or row["overseas"]
                if row["status"] == "auction":
                    players.append({k: row[k] for k in ("name", "role", "base_price", "overseas")})
    return players, nationality


def _text(value):
    return "" if value is None else str(value).strip()


def _player_name_headers(tab):
    return [cell for row in tab.iter_rows() for cell in row
            if _text(cell.value).lower() == "player name"]


def _read_table(tab, header):
    columns = {}
    for col in range(header.column, tab.max_column + 1):
        label = _text(tab.cell(header.row, col).value).lower()
        if not label:
            break
        columns[label] = col

    for row in range(header.row + 1, tab.max_row + 1):
        def value(label):
            return tab.cell(row, columns[label]).value if label in columns else None

        name = _text(value("player name"))
        if not name:
            continue

        role = _text(value("role"))
        nationality = value("nationality") if "nationality" in columns else value("overseas")
        yield {
            "name": name,
            "role": ROLE_NAMES.get(role.lower(), role),
            "base_price": _price(value("base price")),
            "status": _text(value("status")).lower(),
            "overseas": _text(nationality).lower() not in NOT_OVERSEAS,
        }


def _price(value):
    try:
        return f"{float(value):g}"
    except (TypeError, ValueError):
        return None