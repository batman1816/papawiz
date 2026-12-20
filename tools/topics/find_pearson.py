"""Find Pearson qualification pages and their specification PDF links (topic-tree source
discovery). Usage: python3 -I find_pearson.py OUTDIR"""
import json
import os
import re
import sys
import time

import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
BASE = "https://qualifications.pearson.com/en/qualifications/"
IG = "edexcel-international-gcses/"
IA = "edexcel-international-advanced-levels/"
CANDIDATES = {
    "4MA1": [IG + "international-gcse-mathematics-a-2016.html"],
    "4MB1": [IG + "international-gcse-mathematics-b-2017.html", IG + "international-gcse-mathematics-b-2018.html", IG + "international-gcse-mathematics-b-2016.html"],
    "4PM1": [IG + "international-gcse-further-pure-mathematics-2017.html", IG + "international-gcse-further-pure-mathematics-2016.html"],
    "4PH1": [IG + "international-gcse-physics-2017.html"],
    "4CH1": [IG + "international-gcse-chemistry-2017.html"],
    "4BI1": [IG + "international-gcse-biology-2017.html"],
    "4HB1": [IG + "international-gcse-human-biology-2017.html"],
    "4AC1": [IG + "international-gcse-accounting-2017.html"],
    "4EC1": [IG + "international-gcse-economics-2017.html"],
    "4BS1": [IG + "international-gcse-business-2017.html"],
    "4CM1": [IG + "international-gcse-commerce-2017.html"],
    "4IT1": [IG + "international-gcse-ict-2017.html", IG + "international-gcse-information-and-communication-technology-2017.html"],
    "4EA1": [IG + "international-gcse-english-language-a-2016.html"],
    "4EB1": [IG + "international-gcse-english-language-b-2016.html"],
    "4ET1": [IG + "international-gcse-english-literature-2016.html"],
    "4BN1": [IG + "international-gcse-bangla-2017.html", IG + "international-gcse-bangla-2016.html"],
    "YMA01": [IA + "mathematics-2018.html"],
    "YPH11": [IA + "physics-2018.html"],
    "YCH11": [IA + "chemistry-2018.html"],
    "YBI11": [IA + "biology-2018.html"],
    "YAC11": [IA + "accounting-2018.html", IA + "accounting-2016.html"],
    "YEC11": [IA + "economics-2018.html"],
    "YBS11": [IA + "business-2018.html"],
    "YIT11": [IA + "information-technology-2018.html", IA + "information-technology-2019.html"],
    "YLA11": [IA + "law-2018.html", IA + "law-2019.html"],
    "YPS01": [IA + "psychology-2015.html", IA + "psychology-2018.html"],
    "YFR01": [IA + "french-2016.html", IA + "french-2008.html", IA + "french.html"],
    "YSP01": [IA + "spanish-2016.html", IA + "spanish-2008.html", IA + "spanish.html"],
}

outdir = sys.argv[1]
os.makedirs(outdir, exist_ok=True)
found = {}
s = requests.Session()
s.headers.update(UA)
for code, slugs in CANDIDATES.items():
    found[code] = None
    for slug in slugs:
        try:
            r = s.get(BASE + slug, timeout=60)
        except requests.RequestException as e:
            print(code, slug, "ERR", e)
            time.sleep(2)
            continue
        time.sleep(1.0)
        if r.status_code != 200 or "404" in r.url:
            print(code, slug, "miss", r.status_code)
            continue
        with open(os.path.join(outdir, f"edx-{code}.html"), "w", encoding="utf-8") as f:
            f.write(r.text)
        pdfs = sorted(set(re.findall(r'/content/dam/pdf/[^"\']+?\.pdf', r.text)))
        specs = [p for p in pdfs if re.search(r'spec', p, re.I)]
        found[code] = {"page": BASE + slug, "spec_pdfs": specs}
        print(code, slug, "OK", specs)
        break
json.dump(found, open(os.path.join(outdir, "pearson_found.json"), "w"), indent=1)
