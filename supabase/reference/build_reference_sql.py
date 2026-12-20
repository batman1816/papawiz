"""Builds supabase/migrations/..._reference_data.sql: boards, qualifications, subjects,
syllabuses (the 63 Cambridge / Edexcel syllabuses commonly taken in Bangladesh, from the
AutomatePapers public catalogue), one '2021-2025 papers' version each, question types,
difficulty levels, plans, plan features and public app settings. Deterministic output."""
import hashlib
import json
import sys


def nid(key):
    """Name-based UUID, same scheme as supabase/seed/generate_seed.mjs, so the sample seed and
    the real reference data agree on the ids of shared rows (question types, plans, subjects...)."""
    h = hashlib.sha1(f"papawiz-seed:{key}".encode()).hexdigest()
    variant = format((int(h[16], 16) & 0x3) | 0x8, "x")
    return f"{h[0:8]}-{h[8:12]}-5{h[13:16]}-{variant}{h[17:20]}-{h[20:32]}"

BOARDS = [
    ("cambridge", "Cambridge International", "Cambridge", "https://www.cambridgeinternational.org"),
    ("edexcel", "Pearson Edexcel", "Edexcel", "https://qualifications.pearson.com"),
]
QUALS = [  # board, slug, name, level label
    ("cambridge", "igcse", "Cambridge IGCSE", "IGCSE"),
    ("cambridge", "o-level", "Cambridge O Level", "O Level"),
    ("cambridge", "as-a-level", "Cambridge International AS & A Level", "AS & A Level"),
    ("edexcel", "international-gcse", "Pearson Edexcel International GCSE", "International GCSE"),
    ("edexcel", "international-a-level", "Pearson Edexcel International AS & A Level", "International A Level"),
]
SUBJECTS = {
    "accounting": "Accounting", "bangla": "Bangla", "bangladesh-studies": "Bangladesh Studies",
    "bengali": "Bengali", "biology": "Biology", "business": "Business", "business-studies": "Business Studies",
    "chemistry": "Chemistry", "commerce": "Commerce", "computer-science": "Computer Science",
    "economics": "Economics", "english-first-language": "English (First Language)",
    "english-language": "English Language", "english-language-a": "English Language A",
    "english-language-b": "English Language B", "english-literature": "English Literature",
    "environmental-management": "Environmental Management", "french": "French",
    "further-pure-mathematics": "Further Pure Mathematics", "human-biology": "Human Biology",
    "ict": "Information and Communication Technology", "information-technology": "Information Technology",
    "law": "Law", "mathematics": "Mathematics", "mathematics-a": "Mathematics A", "mathematics-b": "Mathematics B",
    "mathematics-d": "Mathematics (Syllabus D)", "additional-mathematics": "Additional Mathematics",
    "physics": "Physics", "psychology": "Psychology", "spanish": "Spanish",
}
# board, qualification, code, title, subject slug, manifest (board, level, subject)
SYLLABUSES = [
    ("cambridge", "igcse", "0452", "Accounting", "accounting", ("Cambridge", "IGCSE", "Accounting")),
    ("cambridge", "igcse", "0610", "Biology", "biology", ("Cambridge", "IGCSE", "Biology")),
    ("cambridge", "igcse", "0450", "Business Studies", "business-studies", ("Cambridge", "IGCSE", "Business Studies")),
    ("cambridge", "igcse", "0620", "Chemistry", "chemistry", ("Cambridge", "IGCSE", "Chemistry")),
    ("cambridge", "igcse", "0478", "Computer Science", "computer-science", ("Cambridge", "IGCSE", "Computer Science")),
    ("cambridge", "igcse", "0455", "Economics", "economics", ("Cambridge", "IGCSE", "Economics")),
    ("cambridge", "igcse", "0500", "First Language English", "english-first-language", ("Cambridge", "IGCSE", "English First Language")),
    ("cambridge", "igcse", "0417", "Information and Communication Technology", "ict", ("Cambridge", "IGCSE", "ICT")),
    ("cambridge", "igcse", "0580", "Mathematics", "mathematics", ("Cambridge", "IGCSE", "Mathematics")),
    ("cambridge", "igcse", "0606", "Additional Mathematics", "additional-mathematics", ("Cambridge", "IGCSE", "Mathematics Additional")),
    ("cambridge", "igcse", "0625", "Physics", "physics", ("Cambridge", "IGCSE", "Physics")),
    ("cambridge", "o-level", "7707", "Accounting", "accounting", ("Cambridge", "O-Level", "Accounting")),
    ("cambridge", "o-level", "7094", "Bangladesh Studies", "bangladesh-studies", ("Cambridge", "O-Level", "Bangladesh Studies")),
    ("cambridge", "o-level", "3204", "Bengali", "bengali", ("Cambridge", "O-Level", "Bengali")),
    ("cambridge", "o-level", "5090", "Biology", "biology", ("Cambridge", "O-Level", "Biology")),
    ("cambridge", "o-level", "7115", "Business Studies", "business-studies", ("Cambridge", "O-Level", "Business Studies")),
    ("cambridge", "o-level", "5070", "Chemistry", "chemistry", ("Cambridge", "O-Level", "Chemistry")),
    ("cambridge", "o-level", "2210", "Computer Science", "computer-science", ("Cambridge", "O-Level", "Computer Science")),
    ("cambridge", "o-level", "2281", "Economics", "economics", ("Cambridge", "O-Level", "Economics")),
    ("cambridge", "o-level", "1123", "English Language", "english-language", ("Cambridge", "O-Level", "English Language")),
    ("cambridge", "o-level", "5014", "Environmental Management", "environmental-management", ("Cambridge", "O-Level", "Environmental Management")),
    ("cambridge", "o-level", "4037", "Additional Mathematics", "additional-mathematics", ("Cambridge", "O-Level", "Mathematics Additional")),
    ("cambridge", "o-level", "4024", "Mathematics (Syllabus D)", "mathematics-d", ("Cambridge", "O-Level", "Mathematics D")),
    ("cambridge", "o-level", "5054", "Physics", "physics", ("Cambridge", "O-Level", "Physics")),
    ("cambridge", "as-a-level", "9706", "Accounting", "accounting", ("Cambridge", "A-Level", "Accounting")),
    ("cambridge", "as-a-level", "9700", "Biology", "biology", ("Cambridge", "A-Level", "Biology")),
    ("cambridge", "as-a-level", "9609", "Business", "business", ("Cambridge", "A-Level", "Business")),
    ("cambridge", "as-a-level", "9701", "Chemistry", "chemistry", ("Cambridge", "A-Level", "Chemistry")),
    ("cambridge", "as-a-level", "9618", "Computer Science", "computer-science", ("Cambridge", "A-Level", "Computer Science")),
    ("cambridge", "as-a-level", "9708", "Economics", "economics", ("Cambridge", "A-Level", "Economics")),
    ("cambridge", "as-a-level", "8291", "Environmental Management", "environmental-management", ("Cambridge", "A-Level", "Environmental Management")),
    ("cambridge", "as-a-level", "9084", "Law", "law", ("Cambridge", "A-Level", "Law")),
    ("cambridge", "as-a-level", "9709", "Mathematics", "mathematics", ("Cambridge", "A-Level", "Mathematics")),
    ("cambridge", "as-a-level", "9702", "Physics", "physics", ("Cambridge", "A-Level", "Physics")),
    ("cambridge", "as-a-level", "9990", "Psychology", "psychology", ("Cambridge", "A-Level", "Psychology")),
    ("edexcel", "international-gcse", "4AC1", "Accounting", "accounting", ("Edexcel", "IGCSE", "Accounting")),
    ("edexcel", "international-gcse", "4BN1", "Bangla", "bangla", ("Edexcel", "IGCSE", "Bangla")),
    ("edexcel", "international-gcse", "4BI1", "Biology", "biology", ("Edexcel", "IGCSE", "Biology")),
    ("edexcel", "international-gcse", "4BS1", "Business", "business", ("Edexcel", "IGCSE", "Business Studies")),
    ("edexcel", "international-gcse", "4CH1", "Chemistry", "chemistry", ("Edexcel", "IGCSE", "Chemistry")),
    ("edexcel", "international-gcse", "4CM1", "Commerce", "commerce", ("Edexcel", "IGCSE", "Commerce")),
    ("edexcel", "international-gcse", "4EC1", "Economics", "economics", ("Edexcel", "IGCSE", "Economics")),
    ("edexcel", "international-gcse", "4EA1", "English Language A", "english-language-a", ("Edexcel", "IGCSE", "English Language A")),
    ("edexcel", "international-gcse", "4EB1", "English Language B", "english-language-b", ("Edexcel", "IGCSE", "English Language B")),
    ("edexcel", "international-gcse", "4ET1", "English Literature", "english-literature", ("Edexcel", "IGCSE", "English Literature")),
    ("edexcel", "international-gcse", "4PM1", "Further Pure Mathematics", "further-pure-mathematics", ("Edexcel", "IGCSE", "Further Pure Mathematics")),
    ("edexcel", "international-gcse", "4HB1", "Human Biology", "human-biology", ("Edexcel", "IGCSE", "Human Biology")),
    ("edexcel", "international-gcse", "4IT1", "Information and Communication Technology", "ict", ("Edexcel", "IGCSE", "ICT")),
    ("edexcel", "international-gcse", "4MA1", "Mathematics A", "mathematics-a", ("Edexcel", "IGCSE", "Mathematics A")),
    ("edexcel", "international-gcse", "4MB1", "Mathematics B", "mathematics-b", ("Edexcel", "IGCSE", "Mathematics B")),
    ("edexcel", "international-gcse", "4PH1", "Physics", "physics", ("Edexcel", "IGCSE", "Physics")),
    ("edexcel", "international-a-level", "YAC11", "Accounting", "accounting", ("Edexcel", "IAL", "Accounting")),
    ("edexcel", "international-a-level", "YBI11", "Biology", "biology", ("Edexcel", "IAL", "Biology")),
    ("edexcel", "international-a-level", "YBS11", "Business", "business", ("Edexcel", "IAL", "Business")),
    ("edexcel", "international-a-level", "YCH11", "Chemistry", "chemistry", ("Edexcel", "IAL", "Chemistry")),
    ("edexcel", "international-a-level", "YEC11", "Economics", "economics", ("Edexcel", "IAL", "Economics")),
    ("edexcel", "international-a-level", "YFR01", "French", "french", ("Edexcel", "IAL", "French")),
    ("edexcel", "international-a-level", "YIT11", "Information Technology", "information-technology", ("Edexcel", "IAL", "IT")),
    ("edexcel", "international-a-level", "YLA11", "Law", "law", ("Edexcel", "IAL", "Law")),
    ("edexcel", "international-a-level", "YMA01", "Mathematics (with Further and Pure Mathematics units)", "mathematics", ("Edexcel", "IAL", "Mathematics")),
    ("edexcel", "international-a-level", "YPH11", "Physics", "physics", ("Edexcel", "IAL", "Physics")),
    ("edexcel", "international-a-level", "YPS01", "Psychology", "psychology", ("Edexcel", "IAL", "Psychology")),
    ("edexcel", "international-a-level", "YSP01", "Spanish", "spanish", ("Edexcel", "IAL", "Spanish")),
]
TYPES = [  # same values as the seed generator
    ("multiple_choice", "Multiple choice", "One correct option from a list"),
    ("short_answer", "Short answer", "A brief written or numerical answer"),
    ("structured", "Structured", "Several linked parts building on each other"),
    ("essay", "Extended response", "Explain, describe or discuss in sentences"),
    ("calculation", "Calculation", "Numerical working leading to a value"),
    ("data_response", "Data response", "Answers based on a table, graph or data set"),
    ("diagram_based", "Diagram based", "Answers based on a given diagram"),
]
DIFFICULTIES = [("easy", "Easy", 1), ("medium", "Medium", 2), ("hard", "Hard", 3)]
# Feature keys as documented in docs/database.md (plan_features).
PREMIUM_FEATURES = [
    ("pdf.no_platform_watermark", None), ("pdf.custom_watermark", None), ("pdf.custom_branding", None),
    ("templates.save", 50), ("ai.generate", None), ("ai.answers", None), ("ai.mark_schemes", None),
    ("ai.monthly_credits", 200),
]
TEMPLATE_SETTINGS = {"cover": {"show": True}, "header": {"left": "{title}", "right": "{date}"},
                     "footer": {"center": "Page {page} of {pages}"}, "typography": {"font": "serif", "size_pt": 11},
                     "margins_mm": [20, 18, 20, 18], "watermark": {"kind": "platform"}}


def q(s):
    return "null" if s is None else "'" + str(s).replace("'", "''") + "'"


def main(out):
    assert len(SYLLABUSES) == 63, len(SYLLABUSES)
    L = ["-- Reference data generated by supabase/reference/build_reference_sql.py. Do not edit by hand.",
         "-- Syllabus list: the Cambridge and Edexcel syllabuses in AutomatePapers' public catalogue",
         "-- (what students in Bangladesh most commonly take). One '2021-2025 papers' version each;",
         "-- topic trees are loaded separately (ingest_syllabus_tree). Ids of rows the sample seed also",
         "-- creates are name-based (same scheme as supabase/seed/generate_seed.mjs)."]
    L = ["\n".join(L)]
    L.append("insert into public.exam_boards (slug, name, short_name, website_url) values\n  "
             + ",\n  ".join(f"({q(a)}, {q(b)}, {q(c)}, {q(d)})" for a, b, c, d in BOARDS) + "\non conflict (slug) do nothing;")
    L.append("insert into public.qualifications (board_id, slug, name, level_label)\nselect eb.id, x.slug, x.name, x.level from (values\n  "
             + ",\n  ".join(f"({q(b)}, {q(sl)}, {q(n)}, {q(lv)})" for b, sl, n, lv in QUALS)
             + "\n) x(board, slug, name, level) join public.exam_boards eb on eb.slug = x.board\non conflict do nothing;")
    L.append("insert into public.subjects (id, slug, name) values\n  "
             + ",\n  ".join(f"({q(nid('subject:' + sl))}, {q(sl)}, {q(n)})" for sl, n in sorted(SUBJECTS.items()))
             + "\non conflict (slug) do nothing;")
    L.append("insert into public.syllabuses (board_id, qualification_id, subject_id, code, title)\n"
             "select eb.id, qu.id, su.id, x.code, x.title from (values\n  "
             + ",\n  ".join(f"({q(b)}, {q(ql)}, {q(c)}, {q(t)}, {q(su)})" for b, ql, c, t, su, _ in SYLLABUSES)
             + "\n) x(board, qual, code, title, subject)\n"
             "join public.exam_boards eb on eb.slug = x.board\n"
             "join public.qualifications qu on qu.board_id = eb.id and qu.slug = x.qual\n"
             "join public.subjects su on su.slug = x.subject\non conflict do nothing;")
    L.append("""insert into public.syllabus_versions (syllabus_id, version_label, first_exam_year, last_exam_year, status)
select s.id, '2021-2025 papers', 2021, 2025, 'active'
from public.syllabuses s join public.exam_boards eb on eb.id = s.board_id
where eb.slug in ('cambridge', 'edexcel')
  and not exists (select 1 from public.syllabus_versions v where v.syllabus_id = s.id);""")
    L.append("insert into public.question_types (id, slug, name, description) values\n  "
             + ",\n  ".join(f"({q(nid('qt:' + sl))}, {q(sl)}, {q(n)}, {q(d)})" for sl, n, d in TYPES)
             + "\non conflict (slug) do nothing;")
    L.append("insert into public.difficulty_levels (id, slug, name, rank) values\n  "
             + ",\n  ".join(f"({q(nid('dl:' + sl))}, {q(sl)}, {q(n)}, {r})" for sl, n, r in DIFFICULTIES)
             + "\non conflict (slug) do nothing;")
    L.append("-- One premium plan; the billing period (monthly or yearly) lives on the request and subscription.")
    L.append(f"insert into public.plans (id, slug, name, is_active) values\n  ({q(nid('plan:free'))}, 'free', 'Free', true),\n"
             f"  ({q(nid('plan:premium'))}, 'premium', 'Premium', true)\non conflict (slug) do nothing;")
    L.append("insert into public.plan_features (plan_id, feature_key, limit_value)\nselect p.id, x.k, x.lim from (values\n  "
             + ",\n  ".join(f"({q(k)}, {('null::int' if lim is None else str(lim))})" for k, lim in PREMIUM_FEATURES)
             + "\n) x(k, lim) join public.plans p on p.slug = 'premium'\non conflict do nothing;")
    L.append("insert into public.paper_templates (id, owner_user_id, name, settings, schema_version) values\n  "
             f"({q(nid('template:classic'))}, null, 'Classic exam paper', {q(json.dumps(TEMPLATE_SETTINGS, separators=(',', ':')))}::jsonb, 1)\non conflict do nothing;")
    L.append("""insert into public.app_settings (key, value, is_public) values
  ('billing.prices', '{"currency":"BDT","premium":{"monthly":299,"yearly":2499},"confirmed_by_owner":false}', true),
  ('billing.payment', '{"methods":[{"id":"bkash","name":"bKash","account":"","kind":"Send Money"},{"id":"nagad","name":"Nagad","account":"","kind":"Send Money"},{"id":"bank","name":"Bank transfer","account":"","kind":"Transfer"}],"instructions":"Send the amount, then enter the transaction ID here. We activate Premium within 24 hours."}', true),
  ('site.notice', '{"text":null}', true)
on conflict (key) do nothing;""")
    open(out, "w").write("\n\n".join(L) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
