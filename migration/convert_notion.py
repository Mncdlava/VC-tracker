"""Convert the Notion export into (1) review files for a human and (2) one SQL
file that imports everything into Supabase.

Input  (migration/data/, not in git - confidential):
    entreprises.json          Notion "Entreprises" rows
    a_valider_page*.json      Notion "À valider" rows (several pages)
    levees.json               Notion "Levées" rows

Output (migration/data/):
    review_companies.csv      every value that was CHANGED by the conversion,
                              one line per company + field, flagged lines first
    review_detections.csv     same for À valider / Levées rows
    import.sql                paste into the Supabase SQL Editor to import

Safe to run again: ids are derived from the Notion page ids, and the SQL uses
"on conflict do nothing", so importing twice never creates duplicates - a
second run only adds rows that are new in Notion.

Usage:  python3 migration/convert_notion.py
"""

import csv
import glob
import json
import os
import re
import uuid
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")

# Fixed namespace so the same Notion page always gets the same Supabase id.
ID_NAMESPACE = uuid.UUID("6f0c4c52-6a1e-4b7c-9a52-0d3f1b6f2a10")


def notion_id(page_url):
    return str(uuid.uuid5(ID_NAMESPACE, page_url.split("/")[-1].split("?")[0]))


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------

def clean(text):
    """Remove the Markdown escaping Notion adds ("\\$22B" -> "$22B")."""
    text = re.sub(r"\\([\\`*_{}\[\]()#+\-.!$~|<>])", r"\1", text or "")
    return text.replace("<br>", "\n").strip()


def normalize_name(name):
    return " ".join((name or "").split()).lower() or None


def none_if_empty(text):
    text = (text or "").strip()
    return text or None


# ---------------------------------------------------------------------------
# Money: "$11B (secondaire janv. 2026)" -> 11000000000, USD, 2026-01-01
# ---------------------------------------------------------------------------

UNKNOWN = {"", "not disclosed", "non communiqué", "non communique", "non public",
           "n/a", "—", "-", "–", "research: no arr"}

UNITS = {
    "k": 1e3, "m": 1e6, "mn": 1e6, "million": 1e6, "millions": 1e6, "mio": 1e6,
    "b": 1e9, "bn": 1e9, "billion": 1e9, "billions": 1e9,
    "milliard": 1e9, "milliards": 1e9,
}

MONTHS = {
    "jan": 1, "janv": 1, "january": 1, "janvier": 1, "feb": 2, "fév": 2, "fev": 2,
    "february": 2, "février": 2, "mar": 3, "mars": 3, "march": 3, "apr": 4, "avr": 4,
    "april": 4, "avril": 4, "may": 5, "mai": 5, "jun": 6, "juin": 6, "june": 6,
    "jul": 7, "juil": 7, "july": 7, "juillet": 7, "aug": 8, "août": 8, "aout": 8,
    "august": 8, "sep": 9, "sept": 9, "september": 9, "septembre": 9, "oct": 10,
    "october": 10, "octobre": 10, "nov": 11, "november": 11, "novembre": 11,
    "dec": 12, "déc": 12, "december": 12, "décembre": 12,
}

NUMBER = re.compile(
    r"(?P<num>\d+(?:[.,]\d+)?)\s*\+?\s*[€$£]?\s*(?P<unit>bn|billions?|milliards?|millions?|mio|mn|[kmb])?(?![a-z])",
    re.IGNORECASE,
)

# Words that mean the figure is not what the column claims to hold.
NOT_ARR_WORDS = ("rev", "revenue", "contrat", "contract", "volume", "traded")
ROUND_WORDS = ("series", "seed", "pipe", "spac", "round", "extension")


def detect_currency(text):
    low = text.lower()
    if "$" in text or "usd" in low:
        return "USD"
    if "€" in text or "eur" in low:
        return "EUR"
    if "£" in text or "gbp" in low:
        return "GBP"
    return None


def detect_date(text):
    """Month + year -> first day of that month. A year alone is too vague to
    store as a date (it would look precise), so it returns None."""
    low = text.lower()
    m = re.search(r"([a-zéûè]{3,9})\.?\s+(20\d\d)", low)
    if m and m.group(1) in MONTHS:
        return date(int(m.group(2)), MONTHS[m.group(1)], 1).isoformat()
    return None


def to_number(num_text, unit):
    num_text = num_text.replace(" ", "")
    if "," in num_text:
        whole, frac = num_text.split(",", 1)
        # "1,200" = thousands separator, "7,4" = decimal comma
        num_text = whole + frac if len(frac) == 3 else whole + "." + frac
    value = float(num_text)
    if unit:
        value *= UNITS[unit.lower()]
    return value


def parse_money(raw, kind):
    """Return dict(amount, currency, date, note, flags) for one figure.

    kind is 'valuation', 'funding_total' or 'arr' - used to spot values that
    are a different kind of figure (revenue in the ARR column, one round in
    the total column...).
    """
    text = clean(raw)
    out = {"amount": None, "currency": None, "date": None, "note": None, "flags": []}
    if text.lower().strip(" .*_") in UNKNOWN:
        return out

    low = text.lower()
    out["currency"] = detect_currency(text)
    out["date"] = detect_date(text)

    if kind == "arr" and any(w in low for w in NOT_ARR_WORDS):
        out["currency"] = out["date"] = None
        out["note"] = text
        out["flags"].append("not ARR (revenue/contracts) - kept as note only")
        return out
    if kind == "funding_total" and re.search(r"\brev\b|revenue", low):
        out["currency"] = out["date"] = None
        out["note"] = text
        out["flags"].append("not a funding total (revenue) - kept as note only")
        return out

    # Strip years so "2026" is not read as an amount.
    scan = re.sub(r"\b(19|20)\d\d\b", " ", text)
    found = [(m.group("num"), m.group("unit")) for m in NUMBER.finditer(scan)]
    if not found:
        out["note"] = text
        out["flags"].append("no amount found - kept as note only")
        out["currency"] = out["date"] = None
        return out

    # A range: "$8–15B", "€6.5M–€8.7M", "$75M-$100+", "$775M and $1.4B"
    is_range = len(found) >= 2 and re.search(r"\d\s*[A-Za-z€$£]*\s*(–|-|to|and|à)\s*[€$£~]?\s*\d", scan)
    if is_range:
        (n1, u1), (n2, u2) = found[0], found[1]
        u1, u2 = u1 or u2, u2 or u1
        low_v, high_v = to_number(n1, u1), to_number(n2, u2)
        if high_v < low_v:
            low_v, high_v = high_v, low_v
        if low_v > 0 and high_v / low_v > 2:
            out["note"] = text
            out["flags"].append("very wide range - no number stored, kept as note")
            return out
        out["amount"] = round((low_v + high_v) / 2)
        out["flags"].append("range - middle value used")
    else:
        n, u = found[0]
        out["amount"] = round(to_number(n, u))
        if len(found) > 1:
            out["flags"].append("several numbers - first one used")

    if out["amount"] is not None and out["amount"] < 1000:
        out["flags"].append("suspiciously small amount (unit missing?)")
    if out["currency"] is None:
        out["flags"].append("currency not stated")
    if kind == "funding_total" and any(w in low for w in ROUND_WORDS):
        out["flags"].append("may be a single round rather than the total")

    # Keep the original wording whenever it says more than just the amount.
    plain = re.fullmatch(r"[~≈]?\s*[$€£]?\s*[\d.,\s]+\s*(bn|b|m|k|million|billion|milliards?)?\s*[$€£]?"
                         r"(\s+(levés|levé|raised|arr|total))?", text, re.IGNORECASE)
    if not plain:
        out["note"] = text
    return out


# ---------------------------------------------------------------------------
# Other conversions
# ---------------------------------------------------------------------------

def parse_employees(raw):
    """'~1 000–1 200 pers.' -> 1100 (middle of a range); '<20 pers.' -> 20."""
    text = clean(raw)
    if not text or text.lower().strip(" .*_") in UNKNOWN:
        return None, None, []
    numbers = [int(re.sub(r"[   ]", "", n))
               for n in re.findall(r"\d{1,3}(?:[   ]\d{3})+|\d+", text)]
    if not numbers:
        return None, text, ["no number found"]
    flags = []
    if len(numbers) >= 2:
        value = round((numbers[0] + numbers[1]) / 2)
        flags.append("range - middle value used")
    else:
        value = numbers[0]
    note = text if (len(numbers) >= 2 or "<" in text or "+" in text) else None
    if "<" in text:
        flags.append("'less than' - upper bound used")
    return value, note, flags


CITY_COUNTRY = {
    "Paris": ("Paris", "France"), "Lille": ("Lille", "France"),
    "London": ("London", "United Kingdom"),
    "San Francisco": ("San Francisco", "United States"), "NYC": ("New York", "United States"),
    "Los Angeles": ("Los Angeles", "United States"), "Palo Alto": ("Palo Alto", "United States"),
    "Amsterdam": ("Amsterdam", "Netherlands"), "Milan": ("Milan", "Italy"),
    "Lisbon": ("Lisbon", "Portugal"), "Stockholm": ("Stockholm", "Sweden"),
    "Vienna": ("Vienna", "Austria"), "Zurich": ("Zurich", "Switzerland"),
    "Frieburg": ("Freiburg", "Germany"), "Munich": ("Munich", "Germany"),
    "Montreal": ("Montreal", "Canada"), "Toronto": ("Toronto", "Canada"),
    "Oslo": ("Oslo", "Norway"),
    "Germany": (None, "Germany"), "Belgium": (None, "Belgium"),
    "Lithuania": (None, "Lithuania"), "California": (None, "United States"),
    "Cambridge": ("Cambridge", None),   # UK or Massachusetts - check by hand
}
NO_LOCATION = {"remote", "Everywhere"}


def parse_location(raw):
    """Pick ONE headquarters (city, country) from the Localisation list."""
    try:
        values = json.loads(raw) if raw else []
    except ValueError:
        values = []
    flags, note = [], None
    usable = [v for v in values if v not in NO_LOCATION]
    # Prefer a real city over a country-only value.
    usable.sort(key=lambda v: CITY_COUNTRY.get(v, (None, None))[0] is None)
    city = country = None
    if usable:
        city, country = CITY_COUNTRY.get(usable[0], (usable[0], None))
        if usable[0] == "Cambridge":
            flags.append("Cambridge: UK or US? country left empty")
        if usable[0] == "Frieburg":
            flags.append("spelling fixed: Frieburg -> Freiburg")
    if len(values) > 1:
        flags.append("several locations - first city kept as HQ")
        note = "Locations listed in Notion: " + ", ".join(values)
    elif values and not usable:
        note = "Location in Notion: " + values[0]
    return city, country, note, flags


def parse_investors(raw):
    """'Sequoia (lead), Accel and Index' -> ['Sequoia', 'Accel', 'Index']"""
    text = clean(raw)
    if not text:
        return [], []
    flags = []
    names = []
    text = text.replace("*", "")                      # leftover bold markers
    for line in text.split("\n"):
        line = line.strip()
        if re.match(r"^[^:]{3,40}:", line):           # "Series D investors: ..."
            line = line.split(":", 1)[1]
            flags.append("label before the names removed")
        if "(" in line:
            line = re.sub(r"\([^)]*\)?", " ", line)   # "(lead)", "(led the ...)"
        # Split on commas, semicolons, slashes, "and"/"et", "&", and on a full
        # stop after a word - but not inside initials like "O.G. Venture".
        for part in re.split(r",|;|/|(?<=[a-z]{2})\.\s+|\band\b|\bet\b|&", line):
            part = re.sub(r"^the\s+", "", part.strip().strip(" .·-+").strip(), flags=re.IGNORECASE)
            if not part or part.lower() in ("autres", "others", "+autres"):
                continue
            names.append(part)
    seen, unique = set(), []
    for n in names:
        if normalize_name(n) not in seen:
            seen.add(normalize_name(n))
            unique.append(n)
    if any(len(n) > 40 for n in unique):
        flags.append("long item - probably not a clean name")
    return unique, sorted(set(flags))


# Manual corrections, applied after the automatic conversion. Each one is
# listed in the review file so it can be checked.
INVESTOR_FIXES = {
    "Neko Health": ["Lightspeed Venture Partners", "O.G. Venture Partners", "Atomico", "General Catalyst"],
    "Fonio.ai": ["20VC", "Angels from Synthesia, HubSpot and Revolut"],
    "Arrakis": ["Blossom Capital", "Accel", "Angels from OpenAI and Datadog"],
    "Pasqal": ["Bpifrance", "European Innovation Council Fund", "LG Electronics", "CMA CGM"],
    "Duna": ["CapitalG", "Index Ventures", "Puzzle Ventures"],
    "Linear": ["Sequoia Capital", "Accel"],          # Notion said "Sequoia Capita"
}
# Notion lists several locations without saying which is the headquarters.
HQ_FIXES = {
    "Doctolib": ("Paris", "France"),
    "Cohere": ("Toronto", "Canada"),
    "Legora": ("Stockholm", "Sweden"),
    "Crunchbase": ("San Francisco", "United States"),
    "CuspAI": ("Cambridge", "United Kingdom"),
}

STAGE_MAP = {"To determine": None, "Aquis": "Acquired", "Scale-up": None}
VALID_STAGES = {"Pre-seed", "Seed", "Series A", "Series B", "Series C", "Series D",
                "Series E", "Series F", "Series G", "Pre-IPO", "Public", "Acquired"}

OUTLETS = {"tech.eu": "Tech.eu", "sifted.eu": "Sifted", "eu-startups.com": "EU-Startups",
           "maddyness.com": "Maddyness", "a16z.substack.com": "a16z",
           "scalingeurope.substack.com": "Scaling Europe"}
URL_RE = re.compile(r"https?://[^\s<>()\[\]]+")


def outlet_of(url):
    host = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    return OUTLETS.get(host, host)


# ---------------------------------------------------------------------------
# SQL output
# ---------------------------------------------------------------------------

def sql(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(int(value)) if float(value).is_integer() else repr(value)
    if isinstance(value, list):
        return "array[" + ", ".join(sql(v) for v in value) + "]::text[]" if value else "'{}'::text[]"
    if isinstance(value, dict):
        return sql(json.dumps(value, ensure_ascii=False)) + "::jsonb"
    return "'" + str(value).replace("'", "''") + "'"


def insert(table, rows):
    if not rows:
        return ""
    cols = list(rows[0].keys())
    values = ",\n".join("  (" + ", ".join(sql(r[c]) for c in cols) + ")" for r in rows)
    return (f"insert into public.{table} ({', '.join(cols)}) values\n{values}\n"
            f"on conflict do nothing;\n\n")


# ---------------------------------------------------------------------------
# Main conversion
# ---------------------------------------------------------------------------

def main():
    entreprises = json.load(open(os.path.join(DATA, "entreprises.json")))["results"]
    a_valider = [r for f in sorted(glob.glob(os.path.join(DATA, "a_valider_page*.json")))
                 for r in json.load(open(f))["results"]]
    levees_path = os.path.join(DATA, "levees.json")
    levees = json.load(open(levees_path))["results"] if os.path.exists(levees_path) else []

    review_c, review_d = [], []

    def note_c(company, field, before, after, flags=()):
        review_c.append({"company": company, "field": field, "notion_value": before,
                         "new_value": after, "check": "; ".join(flags)})

    # ---- companies -------------------------------------------------------
    companies, by_name = [], {}
    for e in entreprises:
        name = clean(e["Name"])
        cid = notion_id(e["url"])
        by_name[normalize_name(name)] = cid
        notes = []

        row = {"id": cid, "name": name}

        stade_raw = e.get("Stade") or None
        stade = STAGE_MAP.get(stade_raw, stade_raw)
        if stade not in VALID_STAGES:
            stade = None
        row["stade"] = stade
        if stade != stade_raw:
            note_c(name, "stade", stade_raw, stade)

        row["secteur"] = none_if_empty(clean(e.get("Secteur")))
        row["modele_de_revenue"] = e.get("Modèle de revenue") or None
        row["marche_cible"] = e.get("Marché cible") or None

        city, country, loc_note, loc_flags = parse_location(e.get("Localisation"))
        if name in HQ_FIXES:
            city, country = HQ_FIXES[name]
            loc_flags = ["MANUAL: headquarters set by hand"]
        row["hq_city"], row["hq_country"] = city, country
        if e.get("Localisation"):
            note_c(name, "location", e.get("Localisation"), f"{city or '-'} / {country or '-'}", loc_flags)
        if loc_note:
            notes.append(loc_note)

        row["website"] = none_if_empty(e.get("userDefined:URL"))

        figures_note = []
        for kind, column in (("valuation", "Valorisation"), ("funding_total", "Funding total"),
                             ("arr", "ARR Claimed ")):
            raw = e.get(column) or ""
            parsed = parse_money(raw, kind)
            row[f"{kind}_amount"] = parsed["amount"]
            row[f"{kind}_currency"] = parsed["currency"]
            row[f"{kind}_date"] = parsed["date"]
            if parsed["note"]:
                figures_note.append(f"{column.strip()}: {parsed['note']}")
            if clean(raw):
                shown = "-" if parsed["amount"] is None else (
                    f"{parsed['amount']:,.0f} {parsed['currency'] or '?'}"
                    + (f" ({parsed['date']})" if parsed["date"] else ""))
                note_c(name, kind, clean(raw), shown, parsed["flags"])

        employees, emp_note, emp_flags = parse_employees(e.get("Taille approximative"))
        if emp_note:
            figures_note.append(f"Taille approximative: {emp_note}")
        if e.get("Taille approximative"):
            note_c(name, "employees", e.get("Taille approximative"), employees, emp_flags)

        row["figures_note"] = " | ".join(figures_note) or None
        row["figures_source_url"] = none_if_empty(e.get("Source"))

        investors, inv_flags = parse_investors(e.get("Funds"))
        if name in INVESTOR_FIXES:
            investors, inv_flags = INVESTOR_FIXES[name], ["MANUAL: investor list corrected by hand"]
        row["investors"] = investors
        if clean(e.get("Funds")):
            note_c(name, "investors", clean(e.get("Funds")), " | ".join(investors), inv_flags)

        row["employees_approx"] = employees
        row["concurrents"] = none_if_empty(clean(e.get("Concurrents")))
        user_note = none_if_empty(clean(e.get("Note")))
        row["note"] = "\n".join([n for n in [user_note] + notes if n]) or None
        row["a_creuser"] = e.get("À creuser") == "__YES__"
        try:
            row["etat"] = json.loads(e.get("État") or "[]")
        except ValueError:
            row["etat"] = []
        row["date_derniere_verif"] = e.get("date:Date dernière vérif.:start") or None
        companies.append(row)

    # ---- detections (À valider + Levées) --------------------------------
    detections, sources = [], []
    for a in a_valider:
        name = clean(a["Nom"])
        did = notion_id(a["url"])
        flags = []

        company_id = None
        rel = a.get("Entreprise existante")
        if rel:
            try:
                company_id = notion_id(json.loads(rel)[0])
            except (ValueError, IndexError):
                company_id = None
        if company_id is None:
            company_id = by_name.get(normalize_name(name))

        status = a.get("Statut") or "À valider"
        review_note = None
        if status == "Promu" and company_id is None:
            status = "À valider"
            review_note = "Promoted in Notion, but the company was not in Entreprises - please review again."
            flags.append("was Promu in Notion without a company - back to À valider")

        valuation = parse_money(a.get("Valorisation annoncée") or "", "valuation")
        if clean(a.get("Valorisation annoncée")) and (valuation["flags"] or valuation["note"]):
            flags.extend("valuation: " + f for f in valuation["flags"])
        investors, inv_flags = parse_investors(a.get("Investisseurs"))
        flags.extend("investors: " + f for f in inv_flags)

        detected_on = a.get("date:Date détection:start")
        detections.append({
            "id": did,
            "company_id": company_id,
            "company_name": name,
            "round_type": a.get("Type de tour") or None,
            "amount": a.get("Montant"),
            "currency": a.get("Devise") or None,
            "valuation_amount": valuation["amount"],
            "valuation_currency": valuation["currency"],
            "investors": investors,
            "sector_detected": none_if_empty(clean(a.get("Secteur détecté"))),
            "summary": none_if_empty(clean(a.get("Résumé"))),
            "announced_on": detected_on,
            "status": status,
            "origin": "notion_import",
            # What Notion held, word for word: Claude's extraction (plus any
            # manual edits made in Notion).
            "ai_extraction": {
                "imported_from": "Notion À valider (may include manual edits)",
                "Nom": a.get("Nom"), "Montant": a.get("Montant"), "Devise": a.get("Devise"),
                "Type de tour": a.get("Type de tour"),
                "Valorisation annoncée": clean(a.get("Valorisation annoncée")),
                "Investisseurs": clean(a.get("Investisseurs")),
                "Secteur détecté": clean(a.get("Secteur détecté")),
                "Résumé": clean(a.get("Résumé")),
            },
            "review_note": review_note,
            "created_at": detected_on,
        })
        urls = list(dict.fromkeys(u.rstrip(".,") for u in URL_RE.findall(clean(a.get("Source")))))
        for u in urls:
            sources.append({"detection_id": did, "url": u, "outlet": outlet_of(u)})

        review_d.append({
            "name": name, "status": status,
            "company_link": "linked" if company_id else "new company",
            "valuation_notion": clean(a.get("Valorisation annoncée")),
            "valuation_new": "" if valuation["amount"] is None else
                f"{valuation['amount']:,.0f} {valuation['currency'] or '?'}",
            "investors_notion": clean(a.get("Investisseurs")),
            "investors_new": " | ".join(investors),
            "articles": len(urls),
            "check": "; ".join(flags),
        })

    for l in levees:
        name = clean(l["Nom"])
        company_id = by_name.get(normalize_name(name))
        investors, _ = parse_investors(l.get("Investisseurs"))
        valuation = parse_money(l.get("Valo post-money") or "", "valuation")
        status = "Promu" if company_id else "À valider"
        detections.append({
            "id": notion_id(l["url"]), "company_id": company_id, "company_name": name,
            "round_type": l.get("Type de tour") or None, "amount": l.get("Montant"),
            "currency": l.get("Devise") or None,
            "valuation_amount": valuation["amount"], "valuation_currency": valuation["currency"],
            "investors": investors, "sector_detected": None, "summary": None,
            "announced_on": l.get("date:Date:start") or None, "status": status,
            "origin": "notion_import",
            "ai_extraction": None,
            "review_note": "Imported from the Notion Levées database.",
            "created_at": l.get("date:Date:start") or date.today().isoformat(),
        })
        if l.get("Source"):
            sources.append({"detection_id": notion_id(l["url"]), "url": l["Source"],
                            "outlet": outlet_of(l["Source"])})
        review_d.append({"name": name, "status": status,
                         "company_link": "linked" if company_id else "new company",
                         "valuation_notion": clean(l.get("Valo post-money")), "valuation_new": "",
                         "investors_notion": clean(l.get("Investisseurs")),
                         "investors_new": " | ".join(investors), "articles": 1 if l.get("Source") else 0,
                         "check": "from Levées (almost empty in Notion)"})

    # ---- write files -----------------------------------------------------
    def write_csv(path, rows):
        rows = sorted(rows, key=lambda r: (r["check"] == "",))   # flagged first
        with open(path, "w", newline="", encoding="utf-8-sig") as f:   # -sig: opens cleanly in Excel/Numbers
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)

    write_csv(os.path.join(DATA, "review_companies.csv"), review_c)
    write_csv(os.path.join(DATA, "review_detections.csv"), review_d)

    with open(os.path.join(DATA, "import.sql"), "w", encoding="utf-8") as f:
        f.write("-- Notion -> Supabase import. Generated by migration/convert_notion.py\n"
                "-- Safe to run more than once: existing rows are skipped.\n"
                "-- All-or-nothing: if anything fails, nothing is imported.\n\nbegin;\n\n")
        f.write(insert("companies", companies))
        f.write(insert("funding_detections", detections))
        f.write(insert("detection_sources", sources))
        f.write("commit;\n")

    print(f"companies: {len(companies)}  detections: {len(detections)}  articles: {len(sources)}")
    print(f"review lines: companies {len(review_c)} ({sum(1 for r in review_c if r['check'])} flagged), "
          f"detections {len(review_d)} ({sum(1 for r in review_d if r['check'])} flagged)")


if __name__ == "__main__":
    main()
