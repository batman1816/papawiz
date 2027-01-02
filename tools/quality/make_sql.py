"""Writes the SQL files for the owner from sorting.json. Nothing is run here.

    python3 -I tools/quality/make_sql.py <data dir>/sorting.json "<time the data was read, ISO>"
"""
from __future__ import annotations

import json
import os
import sys
import uuid

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "supabase", "data-fixes")
ADMIN = "(select user_id from public.user_roles where role = 'admin' order by created_at limit 1)"
MARK = '"by": "sorting"'


def array(ids: list) -> str:
    safe = [str(uuid.UUID(i)) for i in ids]
    lines = [",".join(safe[i:i + 6]) for i in range(0, len(safe), 6)]
    return "string_to_array('" + ",\n".join(lines) + "', ',')"


def ids_cte(ids: list) -> str:
    return f"(select trim(both E' \\n' from x)::uuid from unnest({array(ids)}) x)"


def write(name: str, text: str) -> None:
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), "w") as f:
        f.write(text)


def main() -> None:
    with open(sys.argv[1]) as f:
        s = json.load(f)
    read_at = sys.argv[2]
    clean = s["clean"]
    batch = str(uuid.uuid5(uuid.NAMESPACE_URL, "papawiz/sorting/" + ",".join(clean)))

    write("sorting_accept_clean.sql", f"""-- Accepts the {len(clean)} questions the sorting found clean. The owner decides whether to run it.
-- Same columns as "accept all" on /admin/review (public.review_apply): status, verified_at, verified_by; open flags
-- resolved; one row in review_batches, so it also shows under "restore points". Triggers write the audit log.
-- Skips anything no longer waiting, changed since {read_at}, or without a cleared licence and a picture.
-- Run once. Undo: sorting_accept_clean.undo.sql (or the undo button on the page).
with want as {ids_cte(clean).replace('(select', '(select', 1)},
u as (
  update public.questions q set status = 'approved', verified_at = now(), verified_by = {ADMIN}
  where q.id in (select * from want) and q.status = 'needs_review' and q.updated_at <= '{read_at}'
    and q.licence_status::text in ('permitted', 'licensed', 'owner_authorised')
    and exists (select 1 from public.question_assets a where a.question_id = q.id and a.kind::text = 'page_crop')
  returning q.id
), r as (
  update public.review_items i set status = 'resolved', resolved_by = {ADMIN}, resolved_at = now()
  where i.entity_type = 'question' and i.entity_id in (select id from u) and i.status = 'open'
  returning i.id
)
insert into public.review_batches (id, actor_id, action, label, question_ids, item_ids)
select '{batch}', {ADMIN}, 'approve', 'approve: sorted as clean', coalesce((select array_agg(id) from u), '{{}}'),
       coalesce((select array_agg(id) from r), '{{}}')
returning question_count;
""")

    write("sorting_accept_clean.undo.sql", f"""-- Puts the batch back in the queue, like public.review_undo, also after it has left the last ten.
with b as (
  select * from public.review_batches where id = '{batch}' and undone_at is null
), u as (
  update public.questions q set status = 'needs_review', verified_at = null, verified_by = null
  where q.id in (select unnest(question_ids) from b) and q.status = 'approved'
  returning q.id
), r as (
  update public.review_items i set status = 'open', resolved_by = null, resolved_at = null
  where i.id in (select unnest(item_ids) from b) and i.entity_id in (select id from u) and i.status = 'resolved'
  returning i.id
)
update public.review_batches set undone_at = now(), undone_by = {ADMIN}
where id in (select id from b)
returning (select count(*) from u) as restored;
""")

    rows = [(i, "sorted_clean", []) for i in clean]
    rows += [(i, f"sorted_{v}", c) for v in ("look", "broken") for i, c in s[v].items()]
    rows.sort()
    values = ",\n".join(f"('{uuid.UUID(i)}','{tag}','{', '.join(x.replace('_', ' ') for x in codes)}')"
                        for i, tag, codes in rows)
    write("sorting_flags.sql", f"""-- Puts the sorting on /admin/review without changing the database's shape: one open flag per waiting question
-- (sorted_clean / sorted_look / sorted_broken, the reasons in details). The page's "why flagged" chips then filter on
-- them, and "accept all in this filter" on "looks clean" accepts them with the usual typed number and undo.
-- Run BEFORE any accepting. Safe to run twice. Undo: sorting_flags.undo.sql.
insert into public.review_items (entity_type, entity_id, reason, details)
select 'question', q.id, v.tag,
       jsonb_strip_nulls(jsonb_build_object('by', 'sorting', 'why', nullif(v.why, '')))
from (values
{values}
) v(id, tag, why)
join public.questions q on q.id = v.id::uuid and q.status = 'needs_review' and q.updated_at <= '{read_at}'
where not exists (select 1 from public.review_items i
                  where i.entity_type = 'question' and i.entity_id = q.id and i.reason like 'sorted\\_%');
""")
    write("sorting_flags.undo.sql", """-- Removes the sorting's flags (open or resolved). Questions keep whatever status they have.
delete from public.review_items
where entity_type = 'question' and reason like 'sorted\\_%' and details ->> 'by' = 'sorting';
""")
    print(f"clean {len(clean)}, look {len(s['look'])}, broken {len(s['broken'])}; batch {batch}")


if __name__ == "__main__":
    main()
