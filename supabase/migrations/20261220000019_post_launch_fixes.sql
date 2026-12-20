-- Logo / watermark uploads are gated by the documented feature key pdf.custom_branding
-- (docs/database.md, plan_features), not the ad-hoc 'branding.logo' used in 017.
drop policy if exists "user-assets own insert" on storage.objects;
drop policy if exists "user-assets own update" on storage.objects;

create policy "user-assets own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text
              and public.has_entitlement(auth.uid(), 'pdf.custom_branding'));
create policy "user-assets own update" on storage.objects for update to authenticated
  using (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text
              and public.has_entitlement(auth.uid(), 'pdf.custom_branding'));

-- Answers taken from a mark scheme often arrive as a bare value (an MCQ key "B", "3.6"):
-- build the structured content from value_text when none is given.
create or replace function public.answers_default_content()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.content is null and new.value_text is not null then
    new.content := jsonb_build_object('v', 1, 'blocks', jsonb_build_array(jsonb_build_object(
      'type', 'paragraph', 'inlines', jsonb_build_array(jsonb_build_object('type', 'text', 'text', new.value_text)))));
  end if;
  return new;
end
$$;

drop trigger if exists answers_default_content on public.answers;
create trigger answers_default_content
  before insert or update on public.answers
  for each row execute function public.answers_default_content();
