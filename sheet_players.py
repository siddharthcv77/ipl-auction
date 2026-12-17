"""Reads the auction players from the Google Sheet.

A player is up for auction when their row is filled orange, in any tab. The
sheet must be viewable by anyone with the link. It is downloaded as .xlsx
because that export keeps the cell colours, and needs no Google API key.
"""

import colorsys
import io
import re
import xml.etree.ElementTree as ET

import openpyxl
import requests

ROLE_NAMES = {"ar": "All Rounder", "wk": "Wicket Keeper"}
DRAWING_NS = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
# Order in which Excel numbers theme colours in a cell's fill
THEME_ORDER = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3",
               "accent4", "accent5", "accent6", "hlink", "folHlink"]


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
    return read_players(response.content)


def read_players(xlsx_bytes):
    book = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    theme = _theme_colours(book)
    players = []
    for tab in book.worksheets:
        for header in _player_name_headers(tab):
            players.extend(_read_table(tab, header, theme))
    return players


def _text(value):
    return "" if value is None else str(value).strip()


def _player_name_headers(tab):
    return [cell for row in tab.iter_rows() for cell in row
            if _text(cell.value).lower() == "player name"]


def _read_table(tab, header, theme):
    columns = {}
    for col in range(header.column, tab.max_column + 1):
        label = _text(tab.cell(header.row, col).value).lower()
        if not label:
            break
        columns[label] = col

    for row in range(header.row + 1, tab.max_row + 1):
        name_cell = tab.cell(row, header.column)
        name = _text(name_cell.value)
        if not name or not _is_orange(name_cell, theme):
            continue

        def value(label):
            return tab.cell(row, columns[label]).value if label in columns else None

        role = _text(value("role"))
        yield {
            "name": name,
            "role": ROLE_NAMES.get(role.lower(), role),
            "base_price": _price(value("base price")),
        }


def _price(value):
    try:
        return f"{float(value):g}"
    except (TypeError, ValueError):
        return None


def _theme_colours(book):
    if not book.loaded_theme:
        return []
    scheme = ET.fromstring(book.loaded_theme).find(f".//{DRAWING_NS}clrScheme")
    if scheme is None:
        return []
    colours = []
    for name in THEME_ORDER:
        entry = scheme.find(DRAWING_NS + name)
        colour = entry[0] if entry is not None and len(entry) else None
        colours.append(None if colour is None
                       else colour.get("lastClr") or colour.get("val"))
    return colours


def _is_orange(cell, theme):
    if cell.fill.fill_type != "solid":
        return False
    colour = cell.fill.fgColor
    if colour.type == "rgb":
        rgb = colour.rgb[-6:]
    elif colour.type == "theme" and colour.theme < len(theme):
        rgb = theme[colour.theme]
    else:
        return False
    if not rgb or not re.fullmatch(r"[0-9A-Fa-f]{6}", rgb):
        return False
    hue, saturation, _ = colorsys.rgb_to_hsv(
        *(int(rgb[i:i + 2], 16) / 255 for i in (0, 2, 4)))
    # Between red and yellow; any shade of orange counts
    return 15 <= hue * 360 <= 42 and saturation >= 0.15
