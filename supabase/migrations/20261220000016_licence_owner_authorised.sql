-- Past papers loaded on the owner's instruction (2026-12-19) are third-party copyright
-- (Cambridge / Pearson). 'owner_authorised' records truthfully that the platform owner
-- authorised their use; it is not a licence from the rights holder. See docs/decisions.md.
-- (A new enum value cannot be used in the transaction that adds it, hence its own migration.)

alter type public.licence_status add value if not exists 'owner_authorised';
