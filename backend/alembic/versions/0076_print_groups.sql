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

CREATE TABLE public.print_group_intake (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.print_group_intake DEFAULT VALUES;

CREATE TABLE public.print_groups (
 id uuid PRIMARY KEY,
 reference text NOT NULL UNIQUE,
 requested_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
 status text NOT NULL CHECK(status IN ('queued','rendering','uploading','ready','failed','deletion_pending','cleanup_failed','deleted')),
 order_count integer NOT NULL CHECK(order_count > 0),
 logical_count integer NOT NULL CHECK(logical_count > 0),
 copy_count integer NOT NULL CHECK(copy_count >= logical_count),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts >= 0),
 failure_code text,
 ready_at timestamptz,
 deletion_source text CHECK(deletion_source IN ('manual','all_delivered')),
 deletion_reason text,
 deletion_requested_by uuid REFERENCES auth.users(id),
 deletion_requested_at timestamptz,
 deleted_at timestamptz,
 CHECK ((deletion_source IS NULL) = (deletion_requested_at IS NULL)),
 CHECK (deletion_source IS DISTINCT FROM 'manual' OR (deletion_requested_by IS NOT NULL AND deletion_reason IS NOT NULL)),
 CHECK ((status='deleted') = (deleted_at IS NOT NULL))
);
CREATE INDEX print_groups_recent ON public.print_groups(created_at DESC,id DESC);
CREATE INDEX print_groups_ready ON public.print_groups(id) WHERE status='ready';

ALTER TABLE public.print_jobs ADD COLUMN print_group_id uuid REFERENCES public.print_groups(id);
ALTER TABLE public.print_jobs ADD CONSTRAINT print_jobs_group_order UNIQUE(id,order_id,print_group_id);

CREATE TABLE public.print_group_orders (
 group_id uuid NOT NULL REFERENCES public.print_groups(id),
 order_id uuid NOT NULL REFERENCES public.orders(id),
 job_id uuid NOT NULL UNIQUE,
 sequence integer NOT NULL CHECK(sequence > 0),
 order_number text NOT NULL,
 logical_count integer NOT NULL CHECK(logical_count > 0),
 copy_count integer NOT NULL CHECK(copy_count >= logical_count),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
 shipping_sha256 text NOT NULL CHECK(shipping_sha256 ~ '^[0-9a-f]{64}$'),
 payload_ciphertext bytea,
 payload_key_version smallint CHECK(payload_key_version > 0),
 released_at timestamptz,
 PRIMARY KEY(group_id,order_id),
 UNIQUE(group_id,sequence),
 FOREIGN KEY(job_id,order_id,group_id) REFERENCES public.print_jobs(id,order_id,print_group_id),
 CHECK ((payload_ciphertext IS NULL) = (payload_key_version IS NULL))
);
CREATE UNIQUE INDEX print_group_orders_reserved ON public.print_group_orders(order_id) WHERE released_at IS NULL;
CREATE INDEX print_group_orders_order ON public.print_group_orders(order_id);

CREATE TABLE public.print_group_artifacts (
 id uuid PRIMARY KEY,
 group_id uuid NOT NULL REFERENCES public.print_groups(id),
 kind text NOT NULL CHECK(kind IN ('stickers','delivery')),
 public_id text NOT NULL UNIQUE,
 asset_id text UNIQUE,
 resource_type text NOT NULL DEFAULT 'raw' CHECK(resource_type='raw'),
 delivery_type text NOT NULL DEFAULT 'authenticated' CHECK(delivery_type='authenticated'),
 provider_version bigint,
 sha256_hex text CHECK(sha256_hex ~ '^[0-9a-f]{64}$'),
 size_bytes integer CHECK(size_bytes BETWEEN 1 AND 10000000),
 uploaded_at timestamptz,
 deleted_at timestamptz,
 UNIQUE(group_id,kind),
 CHECK ((sha256_hex IS NULL) = (size_bytes IS NULL)),
 CHECK (uploaded_at IS NULL OR (asset_id IS NOT NULL AND provider_version IS NOT NULL AND sha256_hex IS NOT NULL))
);

CREATE FUNCTION public.sr_print_group_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE current_group public.print_groups; member_count integer; logical_count bigint; copy_count bigint; last_sequence integer;
BEGIN
 SELECT * INTO current_group FROM public.print_groups WHERE id=NEW.id;
 SELECT count(*),sum(m.logical_count),sum(m.copy_count),max(m.sequence)
 INTO member_count,logical_count,copy_count,last_sequence
 FROM public.print_group_orders m WHERE m.group_id=NEW.id;
 IF (member_count,logical_count,copy_count,last_sequence) IS DISTINCT FROM
    (current_group.order_count,current_group.logical_count::bigint,current_group.copy_count::bigint,current_group.order_count)
 OR (SELECT count(*) FROM public.print_group_artifacts WHERE group_id=NEW.id)<>2
 OR (current_group.status='ready' AND EXISTS(
     SELECT 1 FROM public.print_group_artifacts WHERE group_id=NEW.id AND (uploaded_at IS NULL OR deleted_at IS NOT NULL)))
 OR (current_group.status='deleted' AND EXISTS(
     SELECT 1 FROM public.print_group_artifacts WHERE group_id=NEW.id AND deleted_at IS NULL))
 THEN RAISE EXCEPTION 'Print group requires complete membership and both artifacts' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER print_group_complete AFTER INSERT OR UPDATE ON public.print_groups
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.sr_print_group_complete();

ALTER TABLE public.durable_jobs ADD COLUMN print_group_id uuid REFERENCES public.print_groups(id);
ALTER TABLE public.durable_jobs DROP CONSTRAINT ck_durable_jobs_kind, DROP CONSTRAINT ck_durable_jobs_order;
ALTER TABLE public.durable_jobs ADD CONSTRAINT ck_durable_jobs_kind CHECK
 (job_kind IN ('allocation.finalize','print.render','finance.sync','retention.cleanup','manufacturing.export','print.group.render','print.group.cleanup'));
ALTER TABLE public.durable_jobs ADD CONSTRAINT ck_durable_jobs_order CHECK
 (job_kind IN ('retention.cleanup','manufacturing.export','print.group.render','print.group.cleanup') OR order_id IS NOT NULL);
ALTER TABLE public.durable_jobs ADD CONSTRAINT durable_print_group_binding CHECK (
 (job_kind IN ('print.group.render','print.group.cleanup')) = (print_group_id IS NOT NULL)
 AND (print_group_id IS NULL OR (print_group_id=aggregate_id AND aggregate_type='print_group' AND order_id IS NULL AND print_job_id IS NULL))
);
CREATE INDEX print_group_jobs_due ON public.durable_jobs(next_attempt_at,created_at)
 WHERE print_group_id IS NOT NULL AND status IN ('pending','retry','leased');

-- A group render can outlast one lease. Extend only the current owner's live
-- group lease. The original claim and completion rules still govern every job.
DO $$ DECLARE definition text; updated text; BEGIN
 SELECT pg_get_functiondef('public.sr_lease_transition()'::regprocedure) INTO definition;
 updated:=replace(definition,' IF current_user=''safereturn_worker'' THEN',
  $patch$ IF current_user='safereturn_worker' AND TG_TABLE_NAME='durable_jobs'
   AND to_jsonb(OLD)->>'job_kind' IN ('print.group.render','print.group.cleanup')
   AND OLD.status='leased' AND NEW.status='leased'
   AND OLD.lease_owner=wid AND OLD.lease_until>clock_timestamp()
   AND NEW.lease_until>=OLD.lease_until AND NEW.lease_until<=clock_timestamp()+interval '15 minutes'
   AND to_jsonb(NEW)-'lease_until'=to_jsonb(OLD)-'lease_until'
  THEN RETURN NEW; END IF;
 IF current_user='safereturn_worker' THEN$patch$);
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected durable lease definition'; END IF;
 EXECUTE updated;
END $$;

ALTER TABLE public.print_group_intake ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_group_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_group_artifacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.print_group_intake,public.print_groups,public.print_group_orders,public.print_group_artifacts FROM PUBLIC,anon,authenticated,safereturn_api,safereturn_worker;

GRANT SELECT,INSERT ON public.print_groups,public.print_group_orders,public.print_group_artifacts TO safereturn_api;
GRANT UPDATE(released_at) ON public.print_group_orders TO safereturn_api;
GRANT UPDATE(status,revision,failure_code,deletion_source,deletion_reason,deletion_requested_by,deletion_requested_at) ON public.print_groups TO safereturn_api;
GRANT SELECT ON public.print_groups,public.print_group_orders,public.print_group_artifacts TO safereturn_worker;
GRANT UPDATE(status,revision,attempts,failure_code,ready_at,deletion_source,deletion_requested_at,deleted_at) ON public.print_groups TO safereturn_worker;
GRANT UPDATE(payload_ciphertext,payload_key_version) ON public.print_group_orders TO safereturn_worker;
GRANT UPDATE(sha256_hex,size_bytes,asset_id,provider_version,uploaded_at,deleted_at) ON public.print_group_artifacts TO safereturn_worker;
GRANT INSERT ON public.durable_jobs TO safereturn_worker;

CREATE POLICY group_api ON public.print_groups FOR ALL TO safereturn_api USING(public.sr_is_staff(ARRAY['operations'])) WITH CHECK(public.sr_is_staff(ARRAY['operations']));
CREATE POLICY group_orders_api ON public.print_group_orders FOR ALL TO safereturn_api USING(public.sr_is_staff(ARRAY['operations'])) WITH CHECK(public.sr_is_staff(ARRAY['operations']));
CREATE POLICY group_artifacts_api ON public.print_group_artifacts FOR ALL TO safereturn_api USING(public.sr_is_staff(ARRAY['operations'])) WITH CHECK(public.sr_is_staff(ARRAY['operations']));
CREATE POLICY group_worker ON public.print_groups FOR ALL TO safereturn_worker USING(public.sr_worker_id() IS NOT NULL);
CREATE POLICY group_orders_worker ON public.print_group_orders FOR ALL TO safereturn_worker USING(public.sr_worker_id() IS NOT NULL);
CREATE POLICY group_artifacts_worker ON public.print_group_artifacts FOR ALL TO safereturn_worker USING(public.sr_worker_id() IS NOT NULL);
CREATE POLICY group_api_queue ON public.durable_jobs FOR INSERT TO safereturn_api
 WITH CHECK (print_group_id IS NOT NULL AND status='pending' AND attempt_count=0 AND public.sr_is_staff(ARRAY['operations'])
 AND (job_kind='print.group.render' OR public.sr_is_staff(ARRAY['security_admin','superadmin'])));
CREATE POLICY group_worker_queue ON public.durable_jobs FOR INSERT TO safereturn_worker
 WITH CHECK (job_kind='print.group.cleanup' AND status='pending' AND attempt_count=0 AND public.sr_worker_id() IS NOT NULL);

CREATE FUNCTION public.sr_print_group_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT enabled FROM public.print_group_intake WHERE singleton
$$;

CREATE FUNCTION public.sr_print_group_lease(gid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT current_setting('role',true)='safereturn_worker' AND EXISTS(
  SELECT 1 FROM public.durable_jobs WHERE print_group_id=gid AND status='leased'
  AND lease_owner=public.sr_worker_id() AND lease_until>clock_timestamp())
$$;
CREATE POLICY group_print_worker ON public.print_jobs FOR SELECT TO safereturn_worker
 USING(print_group_id IS NOT NULL AND public.sr_print_group_lease(print_group_id));
CREATE POLICY group_print_worker_update ON public.print_jobs FOR UPDATE TO safereturn_worker
 USING(print_group_id IS NOT NULL AND public.sr_print_group_lease(print_group_id))
 WITH CHECK(print_group_id IS NOT NULL AND public.sr_print_group_lease(print_group_id));

CREATE FUNCTION public.sr_print_group_membership_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF (to_jsonb(NEW)-'released_at'-'payload_ciphertext'-'payload_key_version')
    IS DISTINCT FROM (to_jsonb(OLD)-'released_at'-'payload_ciphertext'-'payload_key_version')
 OR (OLD.released_at IS NOT NULL AND NEW.released_at IS DISTINCT FROM OLD.released_at)
 OR ((NEW.payload_ciphertext,NEW.payload_key_version) IS DISTINCT FROM (OLD.payload_ciphertext,OLD.payload_key_version)
     AND (NEW.payload_ciphertext IS NOT NULL OR NOT EXISTS(
        SELECT 1 FROM public.print_groups WHERE id=OLD.group_id AND status='deleted')))
 OR (NEW.released_at IS DISTINCT FROM OLD.released_at AND NOT EXISTS(
        SELECT 1 FROM public.print_groups WHERE id=OLD.group_id AND status='deleted' AND deletion_source='manual'))
 THEN RAISE EXCEPTION 'Immutable print group membership' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER print_group_membership_guard BEFORE UPDATE ON public.print_group_orders
 FOR EACH ROW EXECUTE FUNCTION public.sr_print_group_membership_guard();

CREATE FUNCTION public.sr_print_group_legacy_fence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.print_group_id IS DISTINCT FROM OLD.print_group_id THEN
   RAISE EXCEPTION 'Print group binding is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.print_group_id IS NULL AND EXISTS(
   SELECT 1 FROM public.orders WHERE id=NEW.order_id AND commerce_model='single_qr') THEN
  PERFORM 1 FROM public.orders WHERE id=NEW.order_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.print_group_orders WHERE order_id=NEW.order_id AND released_at IS NULL)
   OR (public.sr_print_group_enabled()
     AND NOT EXISTS(SELECT 1 FROM public.print_jobs WHERE order_id=NEW.order_id AND print_group_id IS NULL)
     AND NOT EXISTS(SELECT 1 FROM public.durable_jobs WHERE order_id=NEW.order_id AND job_kind='allocation.finalize'
         AND idempotency_key LIKE 'print.request:%' AND status='leased' AND lease_owner=public.sr_worker_id()))
  THEN RAISE EXCEPTION 'Single QR orders require consolidated generation' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sr_00_print_group_legacy_fence BEFORE INSERT OR UPDATE ON public.print_jobs
 FOR EACH ROW EXECUTE FUNCTION public.sr_print_group_legacy_fence();

DO $$ DECLARE definition text; updated text; BEGIN
 SELECT pg_get_functiondef('public.sr_print_ready()'::regprocedure) INTO definition;
 updated:=replace(definition,') THEN RAISE EXCEPTION ''Ready print job requires retained private artifact''',
 $patch$) AND NOT EXISTS (
  SELECT 1 FROM public.print_group_orders m JOIN public.print_groups g ON g.id=m.group_id
  WHERE m.job_id=jid AND m.released_at IS NULL AND g.status='ready'
  AND (SELECT count(*) FROM public.print_group_artifacts a WHERE a.group_id=g.id
       AND a.uploaded_at IS NOT NULL AND a.deleted_at IS NULL)=2
 ) THEN RAISE EXCEPTION 'Ready print job requires retained private artifact'$patch$);
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected ready print constraint'; END IF;
 EXECUTE updated;
END $$;

-- Keep existing queue entries and allocation events. Never enqueue reserved orders on rollback.
DO $$ DECLARE definition text; updated text; BEGIN
 SELECT pg_get_functiondef('public.sr_typed_print_handoff()'::regprocedure) INTO definition;
 updated:=replace(definition,' -- One bounded event per iteration',
 $patch$ PERFORM pg_advisory_xact_lock_shared(hashtextextended('print-group-intake',0));
 IF public.sr_print_group_enabled() THEN RETURN 0; END IF;
 -- One bounded event per iteration$patch$);
 updated:=replace(updated,'AND NOT EXISTS(SELECT 1 FROM public.typed_print_handoffs',
 $patch$AND NOT EXISTS(SELECT 1 FROM public.print_group_orders m WHERE m.order_id=v.order_id AND m.released_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.typed_print_handoffs$patch$);
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected typed handoff definition'; END IF;
 EXECUTE updated;
END $$;

CREATE FUNCTION public.sr_print_group_shipping(oid uuid) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to((to_jsonb(s)-'created_at')::text,'UTF8')),'hex')
 FROM public.order_shipping_snapshots s WHERE s.order_id=oid
$$;

CREATE FUNCTION public.sr_print_group_candidates(source uuid DEFAULT NULL)
RETURNS TABLE(order_id uuid,order_number text,verified_at timestamptz,allocation_state text,
 logical_count bigint,copy_count bigint,blocker text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.id,o.order_number,a.verified_at,t.state,counts.identities,counts.copies,
 CASE
  WHEN t.order_id IS NULL OR a.id IS NULL OR a.verified_at IS NULL THEN 'settlement_unavailable'
  WHEN t.state<>'allocated' THEN coalesce(t.reason_code,'allocation_incomplete')
  WHEN o.fulfillment_status<>'allocated' THEN 'production_exception'
  WHEN counts.identities=0 OR counts.sized<>counts.identities OR counts.invalid THEN 'product_snapshot_unavailable'
  WHEN NOT EXISTS(SELECT 1 FROM public.order_shipping_snapshots s WHERE s.order_id=o.id AND btrim(s.city)<>'') THEN 'delivery_snapshot_unavailable'
  WHEN NOT public.sr_financial_order_clear(o.id) THEN 'financial_review'
  WHEN EXISTS(SELECT 1 FROM public.order_cancellation_requests c WHERE c.order_id=o.id AND c.status IN
      ('requested','investigating','approved','escalated')) THEN 'cancellation_review'
  WHEN EXISTS(SELECT 1 FROM public.template_order_holds h WHERE h.order_id=o.id)
    OR EXISTS(SELECT 1 FROM public.order_logical_items i JOIN public.order_item_sizes z ON z.logical_item_id=i.id
      WHERE i.order_id=o.id AND NOT public.sr_template_revision_clear(z.revision_id,true)) THEN 'template_review'
  WHEN NOT public.sr_typed_print_clear(o.id) THEN 'allocation_incomplete'
 END
 FROM public.orders o
 LEFT JOIN public.typed_order_settlements t ON t.order_id=o.id
 LEFT JOIN public.payment_attempts a ON a.id=t.attempt_id AND a.state='verified' AND a.amount=o.total_pkr AND a.currency_code=o.currency_code
 CROSS JOIN LATERAL (
   SELECT count(DISTINCT i.id) identities,count(DISTINCT z.logical_item_id) sized,coalesce(sum(z.copies),0) copies,
      coalesce(bool_or(btrim(i.product_name_snapshot)='' OR z.print_spec_snapshot IS NULL),false) invalid
   FROM public.order_logical_items i LEFT JOIN public.order_item_sizes z ON z.logical_item_id=i.id WHERE i.order_id=o.id
 ) counts
 WHERE public.sr_is_staff(ARRAY['operations']) AND o.commerce_model='single_qr' AND o.payment_status='verified'
 AND o.order_status='placed' AND o.fulfillment_status IN ('allocated','unallocated','exception')
 AND NOT EXISTS(SELECT 1 FROM public.shipments s WHERE s.order_id=o.id)
 AND NOT EXISTS(SELECT 1 FROM public.print_group_orders m WHERE m.order_id=o.id AND m.released_at IS NULL AND m.group_id IS DISTINCT FROM source)
 AND (source IS NULL OR EXISTS(SELECT 1 FROM public.print_group_orders m JOIN public.print_groups g ON g.id=m.group_id
    WHERE m.order_id=o.id AND m.group_id=source AND m.released_at IS NULL AND g.status='deleted' AND g.deletion_source='manual'
    AND NOT EXISTS(SELECT 1 FROM public.print_job_qa q JOIN public.print_jobs j ON j.id=q.print_job_id WHERE j.order_id=o.id)))
 AND NOT EXISTS(SELECT 1 FROM public.print_jobs j WHERE j.order_id=o.id AND j.print_group_id IS NULL
   AND (EXISTS(SELECT 1 FROM public.print_artifacts f WHERE f.print_job_id=j.id AND f.deleted_at IS NULL AND f.format='pdf'
               AND (f.retention_until IS NULL OR f.retention_until>clock_timestamp()))
     OR EXISTS(SELECT 1 FROM public.durable_jobs d WHERE d.print_job_id=j.id AND d.job_kind='print.render' AND d.status IN ('pending','leased','retry'))))
 AND NOT EXISTS(SELECT 1 FROM public.durable_jobs d WHERE d.order_id=o.id AND d.job_kind='allocation.finalize'
   AND d.idempotency_key LIKE 'print.request:%' AND d.status IN ('pending','leased','retry'))
$$;

CREATE FUNCTION public.sr_print_group_valid(gid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (public.sr_is_staff(ARRAY['operations']) OR public.sr_print_group_lease(gid))
 AND NOT EXISTS(SELECT 1 FROM public.print_group_orders m WHERE m.group_id=gid
    AND ((NOT EXISTS(SELECT 1 FROM public.shipments h WHERE h.order_id=m.order_id AND h.status IN ('dispatched','delivered')
                 AND h.dispatched_at IS NOT NULL) AND NOT public.sr_typed_print_clear(m.order_id))
         OR public.sr_print_group_shipping(m.order_id) IS DISTINCT FROM m.shipping_sha256))
$$;

CREATE FUNCTION public.sr_print_group_lock_orders(gid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT(public.sr_is_staff(ARRAY['operations']) OR public.sr_print_group_lease(gid)
   OR (current_setting('role',true)='safereturn_worker' AND public.sr_worker_id() IS NOT NULL
       AND EXISTS(SELECT 1 FROM public.print_groups WHERE id=gid AND status IN ('ready','deletion_pending','cleanup_failed','deleted'))))
 THEN RAISE EXCEPTION 'Print group order lock denied' USING ERRCODE='42501'; END IF;
 PERFORM o.id FROM public.orders o JOIN public.print_group_orders m ON m.order_id=o.id
 WHERE m.group_id=gid ORDER BY o.id FOR UPDATE OF o;
END $$;

CREATE FUNCTION public.sr_print_group_delivered(gid uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT count(*)::integer FROM public.print_group_orders m JOIN public.orders o ON o.id=m.order_id
 WHERE m.group_id=gid AND o.fulfillment_status='delivered' AND o.order_status IN ('placed','processing','fulfilled')
 AND (public.sr_is_staff(ARRAY['operations']) OR (current_setting('role',true)='safereturn_worker' AND public.sr_worker_id() IS NOT NULL))
 AND EXISTS(SELECT 1 FROM public.shipments s WHERE s.order_id=o.id AND s.status='delivered' AND s.delivered_at IS NOT NULL)
$$;

CREATE FUNCTION public.sr_print_group_held(gid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.print_group_orders m JOIN public.retention_holds h ON h.released_at IS NULL
  WHERE m.group_id=gid AND ((h.resource_type='order' AND h.resource_id=m.order_id)
   OR (h.resource_type='print_artifact' AND (EXISTS(SELECT 1 FROM public.print_group_artifacts a WHERE a.group_id=gid AND a.id=h.resource_id)
     OR EXISTS(SELECT 1 FROM public.print_artifacts a JOIN public.print_jobs j ON j.id=a.print_job_id
        WHERE j.order_id=m.order_id AND a.id=h.resource_id)))))
$$;

CREATE FUNCTION public.sr_print_group_hold_fence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE affected uuid[];
BEGIN
 IF NEW.resource_type='order' THEN affected:=ARRAY[NEW.resource_id];
 ELSIF NEW.resource_type='print_artifact' THEN
  SELECT array_agg(order_id) INTO affected FROM public.print_group_orders
  WHERE group_id=(SELECT group_id FROM public.print_group_artifacts WHERE id=NEW.resource_id);
  IF affected IS NULL THEN
   SELECT ARRAY[j.order_id] INTO affected FROM public.print_artifacts a JOIN public.print_jobs j ON j.id=a.print_job_id WHERE a.id=NEW.resource_id;
  END IF;
 ELSE RETURN NEW; END IF;
 PERFORM id FROM public.orders WHERE id=ANY(affected) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.print_group_orders m JOIN public.print_groups g ON g.id=m.group_id
    WHERE m.order_id=ANY(affected) AND g.status IN ('deletion_pending','cleanup_failed'))
 THEN RAISE EXCEPTION 'Print group deletion already authorized' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sr_00_print_group_hold_fence BEFORE INSERT ON public.retention_holds
 FOR EACH ROW EXECUTE FUNCTION public.sr_print_group_hold_fence();

CREATE FUNCTION public.sr_print_group_sticker(jid uuid)
RETURNS TABLE(id uuid,format text,size_bytes bigint,sha256_hex text,deleted_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.id,'pdf'::text,a.size_bytes::bigint,a.sha256_hex,a.deleted_at
 FROM public.print_group_orders m JOIN public.print_groups g ON g.id=m.group_id
 JOIN public.print_group_artifacts a ON a.group_id=g.id AND a.kind='stickers'
 WHERE m.job_id=jid AND m.released_at IS NULL AND g.status='ready' AND a.uploaded_at IS NOT NULL AND a.deleted_at IS NULL
 AND (public.sr_is_staff(ARRAY['operations']) OR public.sr_owns_order(m.order_id))
 AND public.sr_print_group_shipping(m.order_id)=m.shipping_sha256
$$;

DO $$ DECLARE definition text; updated text; BEGIN
 SELECT pg_get_functiondef('public.sr_print_qa_complete()'::regprocedure) INTO definition;
 updated:=replace(definition,') THEN RAISE EXCEPTION ''Print release requires artifact-specific physical QA''',
 $patch$) AND NOT EXISTS (
   SELECT 1 FROM public.print_job_qa q CROSS JOIN LATERAL public.sr_print_group_sticker(NEW.id) a
   WHERE q.print_job_id=NEW.id AND q.approved AND q.artifact_sha256=a.sha256_hex
 ) THEN RAISE EXCEPTION 'Print release requires artifact-specific physical QA'$patch$);
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected print release constraint'; END IF; EXECUTE updated;

 SELECT pg_get_functiondef('public.sr_typed_job_qa_guard()'::regprocedure) INTO definition;
 updated:=replace(definition,
  'OR NOT EXISTS(SELECT 1 FROM public.print_artifacts a WHERE a.print_job_id=NEW.print_job_id AND a.sha256_hex=NEW.artifact_sha256 AND a.deleted_at IS NULL)',
  'OR NOT (EXISTS(SELECT 1 FROM public.print_artifacts a WHERE a.print_job_id=NEW.print_job_id AND a.sha256_hex=NEW.artifact_sha256 AND a.deleted_at IS NULL)
           OR EXISTS(SELECT 1 FROM public.sr_print_group_sticker(NEW.print_job_id) a WHERE a.sha256_hex=NEW.artifact_sha256))');
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected physical QA definition'; END IF; EXECUTE updated;

 SELECT pg_get_functiondef('public.sr_standalone_entitled(uuid)'::regprocedure) INTO definition;
 updated:=replace(definition,'   -- Delivered purchases retain entitlement',
 $body$   OR EXISTS(SELECT 1 FROM public.print_jobs j CROSS JOIN LATERAL public.sr_print_group_sticker(j.id) f
      WHERE j.order_id=o.id AND j.job_revision=(SELECT max(n.job_revision) FROM public.print_jobs n WHERE n.order_id=o.id)
      AND j.status IN ('ready','downloaded','qa_passed'))
   OR EXISTS(SELECT 1 FROM public.shipment_items m JOIN public.shipments h ON h.id=m.shipment_id
     JOIN public.print_jobs j ON j.id=m.print_job_id AND j.print_group_id IS NOT NULL
     WHERE m.logical_item_id=a.logical_item_id AND h.order_id=o.id AND h.status='dispatched'
     AND h.dispatched_at IS NOT NULL AND m.packed_qa_confirmed)
   -- Delivered purchases retain entitlement$body$);
 IF updated=definition THEN RAISE EXCEPTION 'Unexpected activation definition'; END IF; EXECUTE updated;

END $$;

CREATE OR REPLACE FUNCTION public.sr_typed_fulfillment_eligible(oid uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.sr_is_staff(ARRAY['operations']) AND (
  EXISTS(SELECT 1 FROM public.shipments s JOIN public.shipment_items i ON i.shipment_id=s.id
   JOIN public.print_jobs j ON j.id=i.print_job_id
   WHERE s.order_id=oid AND s.status IN ('dispatched','delivered') AND s.dispatched_at IS NOT NULL
     AND j.order_id=oid AND j.print_group_id IS NOT NULL AND i.packed_qa_confirmed)
 OR (public.sr_typed_print_clear(oid) AND EXISTS(
  SELECT 1 FROM public.print_jobs j
  WHERE j.order_id=oid AND j.job_revision=(SELECT max(n.job_revision) FROM public.print_jobs n WHERE n.order_id=oid)
  AND (
   (j.status IN ('downloaded','qa_passed') AND EXISTS (
    SELECT 1 FROM public.print_artifacts a WHERE a.print_job_id=j.id
    AND a.format='pdf' AND a.deleted_at IS NULL AND a.deletion_hold_reason IS DISTINCT FROM 'retention.deleting'
    AND (a.retention_until IS NULL OR a.retention_until>clock_timestamp())))
   OR (j.status='qa_passed' AND EXISTS (
    SELECT 1 FROM public.sr_print_group_sticker(j.id) a
    WHERE coalesce((SELECT q.approved AND q.artifact_sha256=a.sha256_hex FROM public.print_job_qa q
     WHERE q.print_job_id=j.id ORDER BY q.created_at DESC,q.id DESC LIMIT 1),false)))
  )))
 )
$$;

CREATE FUNCTION public.sr_print_group_dispatched(oid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.sr_is_staff(ARRAY['operations']) AND EXISTS(
   SELECT 1 FROM public.shipments s JOIN public.shipment_items i ON i.shipment_id=s.id
     JOIN public.print_jobs j ON j.id=i.print_job_id
   WHERE s.order_id=oid AND s.status='dispatched' AND s.dispatched_at IS NOT NULL
     AND j.order_id=oid AND j.print_group_id IS NOT NULL AND i.packed_qa_confirmed)
$$;

REVOKE ALL ON FUNCTION public.sr_print_group_enabled(),public.sr_print_group_lease(uuid),
 public.sr_print_group_membership_guard(),public.sr_print_group_legacy_fence(),
 public.sr_print_group_shipping(uuid),public.sr_print_group_candidates(uuid),public.sr_print_group_valid(uuid),
 public.sr_print_group_lock_orders(uuid),public.sr_print_group_delivered(uuid),public.sr_print_group_held(uuid),
 public.sr_print_group_hold_fence(),public.sr_print_group_sticker(uuid),public.sr_typed_fulfillment_eligible(uuid),
 public.sr_print_group_dispatched(uuid),public.sr_print_group_complete() FROM PUBLIC,anon,authenticated,safereturn_api,safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_print_group_enabled(),public.sr_print_group_valid(uuid),
 public.sr_print_group_lock_orders(uuid),public.sr_print_group_delivered(uuid),public.sr_print_group_held(uuid) TO safereturn_api,safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_print_group_lease(uuid) TO safereturn_worker;
GRANT EXECUTE ON FUNCTION public.sr_print_group_shipping(uuid),public.sr_print_group_candidates(uuid),
 public.sr_print_group_dispatched(uuid) TO safereturn_api;
GRANT EXECUTE ON FUNCTION public.sr_print_group_sticker(uuid) TO safereturn_api;
