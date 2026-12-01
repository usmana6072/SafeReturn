-- Validate the final variant-to-revision state, after an edit has replaced its binding.
DROP TRIGGER sr_template_catalog ON public.product_variants;
CREATE CONSTRAINT TRIGGER sr_template_catalog
AFTER UPDATE ON public.product_variants
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.sr_template_catalog_guard();
