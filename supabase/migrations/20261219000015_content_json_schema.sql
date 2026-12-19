-- Full JSON Schema validation of the question content format (docs/database.md §5).
-- Needs pg_jsonschema (Supabase). Locally, where it is missing, only the structural
-- is_valid_content() CHECKs from the question bank migration apply.

create or replace function public.question_content_json_schema()
returns json
language sql
immutable
parallel safe
as $schema$
  select $json${
    "$schema": "http://json-schema.org/draft-07/schema#",
    "type": "object",
    "required": ["v", "blocks"],
    "properties": {
      "v": { "const": 1 },
      "blocks": { "type": "array", "items": { "$ref": "#/definitions/block" } }
    },
    "definitions": {
      "inline": {
        "type": "object",
        "required": ["type"],
        "properties": {
          "type": { "enum": ["text", "math", "chem"] },
          "text": { "type": "string" },
          "tex":  { "type": "string" },
          "marks": { "type": "array", "items": { "enum": ["bold", "italic", "underline", "sub", "sup"] } }
        }
      },
      "block": {
        "type": "object",
        "required": ["type"],
        "properties": {
          "type": { "enum": ["paragraph", "math_block", "chem", "image", "table", "options", "answer_space", "list"] },
          "inlines": { "type": "array", "items": { "$ref": "#/definitions/inline" } },
          "tex": { "type": "string" },
          "asset_id": { "type": "string" },
          "width_mm": { "type": "number", "minimum": 0 },
          "alt": { "type": "string" },
          "header": { "type": "array" },
          "rows": { "type": "array" },
          "items": { "type": "array" },
          "kind": { "enum": ["lines", "box", "grid", "graph_paper", "none"] },
          "lines": { "type": "integer", "minimum": 0 }
        }
      }
    }
  }$json$::json
$schema$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_jsonschema') then
    alter table public.question_parts add constraint question_parts_content_schema
      check (jsonb_matches_schema(public.question_content_json_schema(), content));
    alter table public.questions add constraint questions_stem_schema
      check (stem is null or jsonb_matches_schema(public.question_content_json_schema(), stem));
    alter table public.mark_schemes add constraint mark_schemes_content_schema
      check (jsonb_matches_schema(public.question_content_json_schema(), content));
    alter table public.answers add constraint answers_content_schema
      check (jsonb_matches_schema(public.question_content_json_schema(), content));
  else
    raise notice 'pg_jsonschema absent: JSON Schema CHECKs on question content skipped (structural checks still apply)';
  end if;
end $$;
