-- The existing instructions table is the version history. Published rows are
-- append-only except for the active marker, and every publication is audited.
DROP POLICY sr_safereturn_api_insert ON public.audit_events;
CREATE POLICY sr_safereturn_api_insert ON public.audit_events FOR INSERT TO safereturn_api
 WITH CHECK ((actor_user_id=public.sr_actor_id() AND
   (actor_kind='customer' OR (actor_kind='staff' AND
    public.sr_is_staff(ARRAY['support','operations','finance','security_admin','superadmin','owner']))))
   OR (actor_user_id IS NULL AND public.sr_actor_id() IS NULL AND actor_kind='anonymous'));

CREATE FUNCTION public.sr_admin_checkout_payment_instructions() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=public.sr_actor_id();
 IF actor IS NULL OR NOT public.sr_mfa() OR NOT EXISTS(
   SELECT 1 FROM public.staff_roles WHERE user_id=actor AND revoked_at IS NULL
   AND role IN ('finance','security_admin','superadmin','owner')
 ) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN (SELECT jsonb_build_object(
   'version',version,'bank_name',bank_name,'account_title',account_title,
   'account_number',account_number,'raast_id',raast_id,'instructions_en',instructions_en,
   'instructions_ur',instructions_ur,'approved_by',approved_by,'approved_at',approved_at,
   'currency_code','PKR') FROM public.checkout_payment_instructions WHERE active);
END $$;
REVOKE ALL ON FUNCTION public.sr_admin_checkout_payment_instructions() FROM PUBLIC,anon,authenticated,safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_admin_checkout_payment_instructions() TO safereturn_api;

CREATE FUNCTION public.sr_publish_checkout_payment_instructions(
 p_bank_name text,p_account_title text,p_account_number text,p_raast_id text,
 p_instructions_en text,p_instructions_ur text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; new_version text;
BEGIN
 actor:=public.sr_actor_id();
 IF actor IS NULL OR NOT public.sr_mfa() OR NOT EXISTS(
   SELECT 1 FROM public.staff_roles WHERE user_id=actor AND revoked_at IS NULL
   AND role IN ('finance','security_admin','superadmin','owner')
 ) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_bank_name IS NULL OR length(btrim(p_bank_name)) NOT BETWEEN 1 AND 160
  OR p_account_title IS NULL OR length(btrim(p_account_title)) NOT BETWEEN 1 AND 160
  OR p_account_number IS NULL OR length(btrim(p_account_number)) NOT BETWEEN 4 AND 80
  OR p_raast_id IS NULL OR length(btrim(p_raast_id)) NOT BETWEEN 4 AND 80
  OR p_instructions_en IS NULL OR length(btrim(p_instructions_en)) NOT BETWEEN 1 AND 2000
  OR p_instructions_ur IS NULL OR length(btrim(p_instructions_ur)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'Invalid payment instructions' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('checkout-payment-instructions-publish',0));
 UPDATE public.checkout_payment_instructions SET active=false WHERE active;
 new_version:=gen_random_uuid()::text;
 INSERT INTO public.checkout_payment_instructions(
   version,bank_name,account_title,account_number,raast_id,instructions_en,instructions_ur,
   approved_by,approved_at,active)
 VALUES(new_version,btrim(p_bank_name),btrim(p_account_title),btrim(p_account_number),btrim(p_raast_id),
   btrim(p_instructions_en),btrim(p_instructions_ur),actor,clock_timestamp(),true);
 INSERT INTO public.audit_events(actor_user_id,actor_kind,action,target_type,reason,safe_details)
 VALUES(actor,'staff','payment_instructions.publish','checkout_payment_instructions',
   'published a new checkout payment instructions version',
   jsonb_build_object('version',new_version));
 RETURN (SELECT jsonb_build_object(
   'version',version,'bank_name',bank_name,'account_title',account_title,
   'account_number',account_number,'raast_id',raast_id,'instructions_en',instructions_en,
   'instructions_ur',instructions_ur,'approved_by',approved_by,'approved_at',approved_at,
   'currency_code','PKR') FROM public.checkout_payment_instructions WHERE version=new_version);
END $$;
REVOKE ALL ON FUNCTION public.sr_publish_checkout_payment_instructions(text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_publish_checkout_payment_instructions(text,text,text,text,text,text) TO safereturn_api;
