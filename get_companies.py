import json
import os
import sys

import requests
from dotenv import load_dotenv

load_dotenv()

NOTION_DASHBOARD_KEY = os.environ.get("NOTION_DASHBOARD_KEY")
NOTION_VERSION = "2025-09-03"

# The "Entreprises" database's data source id (an identifier, not a secret).
ENTREPRISES_DATA_SOURCE_ID = "383b475f-11a2-8007-aea0-000b80d134ea"

OUTPUT_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "companies.json")

# Notion property name -> clean JSON key.
# NOTE: "ARR Claimed " really does have a trailing space in Notion.
FIELD_MAP = {
    "Name": "name",
    "Stade": "stade",
    "Localisation": "localisation",
    "Secteur": "secteur",
    "Valorisation": "valorisation",
    "ARR Claimed ": "arr_claimed",
    "Funding total": "funding_total",
    "Note": "note",
    "Taille approximative": "taille_approximative",
    "URL": "url",
    "Concurrents": "concurrents",
    "Catégorie": "categorie",
    "Modèle de revenue": "modele_de_revenue",
    "Marché cible": "marche_cible",
    "Date dernière vérif.": "date_derniere_verif",
}


def plain_value(prop):
    """Convert one Notion property object into a plain JSON-friendly value."""
    prop_type = prop.get("type")

    if prop_type == "title":
        return "".join(part["plain_text"] for part in prop["title"]) or None
    if prop_type == "rich_text":
        return "".join(part["plain_text"] for part in prop["rich_text"]) or None
    if prop_type == "select":
        return prop["select"]["name"] if prop["select"] else None
    if prop_type == "multi_select":
        return [option["name"] for option in prop["multi_select"]]
    if prop_type == "url":
        return prop["url"]
    if prop_type == "date":
        return prop["date"]["start"] if prop["date"] else None
    if prop_type == "checkbox":
        return prop["checkbox"]
    if prop_type == "number":
        return prop["number"]
    return None


def fetch_all_pages():
    """Read every page from the Entreprises database, handling pagination."""
    pages = []
    payload = {"page_size": 100}

    while True:
        response = requests.post(
            f"https://api.notion.com/v1/data_sources/{ENTREPRISES_DATA_SOURCE_ID}/query",
            headers={
                "Authorization": f"Bearer {NOTION_DASHBOARD_KEY}",
                "Notion-Version": NOTION_VERSION,
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )
        response.raise_for_status()
        data = response.json()

        pages.extend(data["results"])
        if not data.get("has_more"):
            return pages
        payload["start_cursor"] = data["next_cursor"]


def page_to_company(page):
    properties = page.get("properties", {})
    company = {}
    for notion_name, json_key in FIELD_MAP.items():
        prop = properties.get(notion_name)
        company[json_key] = plain_value(prop) if prop else None
    return company


def main():
    if not NOTION_DASHBOARD_KEY or NOTION_DASHBOARD_KEY == "your-notion-dashboard-secret-here":
        print("ERROR: NOTION_DASHBOARD_KEY is not set in your .env file.")
        print("Add a line like: NOTION_DASHBOARD_KEY=ntn_xxxxxxxxxxxx")
        print("Get the value from https://www.notion.so/my-integrations")
        print('and share the "Entreprises" database with that integration in Notion.')
        sys.exit(1)

    pages = fetch_all_pages()
    companies = [page_to_company(page) for page in pages]

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(companies, f, ensure_ascii=False, indent=2)

    print(f"Read {len(companies)} companies from the Entreprises database.")
    print(f"Saved to {OUTPUT_FILE}\n")
    if companies:
        print("Sample (first entry):")
        print(json.dumps(companies[0], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
