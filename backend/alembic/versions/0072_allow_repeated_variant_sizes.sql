-- Variant rows may share a QR symbol size; each remains independently validated
-- against its own type-specific template binding by this deferred publication guard.
DO $migration$
DECLARE
  source text;
  duplicate_clause text;
  old_message text;
  new_message text;
BEGIN
  source := pg_get_functiondef('public.sr_single_catalog_complete()'::regprocedure);
  duplicate_clause := '  OR EXISTS(SELECT 1 FROM public.product_variants WHERE product_id=pid AND is_active GROUP BY size_mm HAVING count(*)>1)';
  IF length(source)-length(replace(source, duplicate_clause, '')) <> length(duplicate_clause) THEN
    RAISE EXCEPTION 'Unexpected single catalog duplicate-size guard';
  END IF;
  source := replace(source, duplicate_clause, '');
  old_message := 'Typed product publication requires unique approved sizes and one verified main image';
  new_message := 'Typed product publication requires approved variants and one verified main image';
  IF length(source)-length(replace(source, old_message, '')) <> length(old_message) THEN
    RAISE EXCEPTION 'Unexpected single catalog publication error message';
  END IF;
  EXECUTE replace(source, old_message, new_message);
END
$migration$;
