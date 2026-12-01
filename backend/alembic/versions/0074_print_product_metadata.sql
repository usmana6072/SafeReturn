CREATE FUNCTION public.sr_print_occurrence_products(oid uuid)
RETURNS TABLE(
 use_id uuid,
 product_id uuid,
 product_title text,
 product_created_at timestamptz,
 size_mm numeric
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT(
  public.sr_is_staff(ARRAY['operations'])
  OR (current_setting('role',true)='safereturn_worker' AND EXISTS(
   SELECT 1 FROM public.durable_jobs d
   WHERE d.order_id=oid
    AND d.job_kind IN ('allocation.finalize','print.render')
    AND d.status='leased'
    AND d.lease_owner=public.sr_worker_id()
    AND d.lease_until>clock_timestamp()
  ))
 ) THEN RETURN; END IF;

 IF EXISTS(SELECT 1 FROM public.orders WHERE id=oid AND commerce_model='single_qr') THEN
  RETURN QUERY SELECT z.id,i.product_id,i.product_name_snapshot,i.created_at,z.size_mm_snapshot
   FROM public.order_item_sizes z
   JOIN public.order_logical_items i ON i.id=z.logical_item_id
   WHERE i.order_id=oid
   ORDER BY i.created_at,i.product_id,z.size_mm_snapshot,z.id;
  RETURN;
 END IF;

 RETURN QUERY SELECT u.id,i.product_id,i.product_name_snapshot,i.created_at,i.size_mm_snapshot
  FROM public.order_item_qr_uses u
  JOIN public.order_items i ON i.id=u.order_item_id
  WHERE i.order_id=oid AND i.fulfillment_method_snapshot='pdf_label'
  ORDER BY i.created_at,i.product_id,i.size_mm_snapshot,i.variant_id,u.id;
END $$;

REVOKE ALL ON FUNCTION public.sr_print_occurrence_products(uuid)
 FROM PUBLIC,anon,authenticated,safereturn_api,safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_print_occurrence_products(uuid)
 TO safereturn_api,safereturn_worker;
