"""Add a narrowly scoped Template QA staff role."""

from alembic import op

revision = "0069_template_qa_role"
down_revision = ("0044_support_dev_exception", "0068_compact_sticker_width_20mm")
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(
        """
        ALTER TABLE public.staff_roles DROP CONSTRAINT ck_staff_roles_role;
        ALTER TABLE public.staff_roles ADD CONSTRAINT ck_staff_roles_role
          CHECK(role IN ('owner','support','operations','finance','security_admin','superadmin','template_qa'));

        DO $migration$
        DECLARE
          source text;
          draft_source text;
          preview_source text;
          qa_start integer;
          qa_end integer;
          tail text;
          qa_segment text;
          old_text text;
          new_text text;
        BEGIN
          draft_source := pg_get_functiondef('public.sr_template_draft_service_v33(uuid,bigint,text,jsonb)'::regprocedure);
          old_text := 'IF public.sr_is_staff(CASE WHEN is_read THEN ARRAY[''operations'',''security_admin'',''superadmin''] ELSE ARRAY[''operations''] END) IS NOT TRUE';
          new_text := 'IF public.sr_is_staff(CASE WHEN is_read THEN ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''preview_input'' THEN ARRAY[''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE';
          IF length(draft_source)-length(replace(draft_source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected template draft read/preview role guard'; END IF;
          EXECUTE replace(draft_source,old_text,new_text);

          preview_source := pg_get_functiondef('public.sr_template_preview_admit(uuid,bigint,text,text)'::regprocedure);
          old_text := 'IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          new_text := 'IF public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          IF length(preview_source)-length(replace(preview_source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected preview admission role guard'; END IF;
          EXECUTE replace(preview_source,old_text,new_text);

          source := pg_get_functiondef('public.sr_template_lifecycle(uuid,bigint,text,jsonb)'::regprocedure);

          old_text := 'ELSE IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          new_text := 'ELSE IF public.sr_is_staff(CASE WHEN action=''manual_review_status'' THEN ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''manual_review_decide'' THEN ARRAY[''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          IF length(source)-length(replace(source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected template lifecycle role guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF action<>''bindings'' AND NOT EXISTS(SELECT 1 FROM public.template_people) THEN RETURN jsonb_build_object(''error'',''PROVIDER_UNAVAILABLE''); END IF;';
          new_text := 'IF action NOT IN(''bindings'',''manual_review_status'',''manual_review_decide'') AND NOT EXISTS(SELECT 1 FROM public.template_people) THEN RETURN jsonb_build_object(''error'',''PROVIDER_UNAVAILABLE''); END IF;';
          IF length(source)-length(replace(source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected template person availability guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF h IS NULL AND action NOT IN(''bindings'',''bind'') THEN RETURN NULL; END IF;';
          new_text := 'IF h IS NULL AND action NOT IN(''bindings'',''bind'',''manual_review_status'',''manual_review_decide'') THEN RETURN NULL; END IF;';
          IF length(source)-length(replace(source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected template human guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF action NOT IN(''bind'',''bindings'') AND assignment IS NULL THEN RETURN NULL; END IF;';
          new_text := 'IF action NOT IN(''bind'',''bindings'',''manual_review_status'',''manual_review_decide'') AND assignment IS NULL THEN RETURN NULL; END IF;';
          IF length(source)-length(replace(source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected template authority assignment guard'; END IF;
          source := replace(source,old_text,new_text);

          qa_start := position('IF action IN (''manual_review_status'',''manual_review_decide'') THEN' IN source);
          IF qa_start=0 THEN RAISE EXCEPTION 'Manual QA lifecycle branch is missing'; END IF;
          tail := substring(source FROM qa_start);
          qa_end := position('IF action IN (''review_status'',''review_decide'') THEN' IN tail);
          IF qa_end=0 THEN RAISE EXCEPTION 'Existing review lifecycle anchor is missing'; END IF;
          qa_segment := substring(tail FROM 1 FOR qa_end-1);

          old_text := 'ARRAY[''operations'',''security_admin'',''superadmin'']';
          new_text := 'ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa'']';
          IF length(qa_segment)-length(replace(qa_segment,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected manual QA read role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);

          old_text := 'IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE THEN RETURN NULL; END IF;';
          new_text := 'IF public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS NOT TRUE THEN RETURN NULL; END IF;';
          IF length(qa_segment)-length(replace(qa_segment,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected manual QA decision role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);

          old_text := '''can_review'',public.sr_is_staff(ARRAY[''operations'']) IS TRUE AND NOT EXISTS';
          new_text := '''can_review'',public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS TRUE AND NOT EXISTS';
          IF length(qa_segment)-length(replace(qa_segment,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected manual QA can_review rule'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);
          source := overlay(source PLACING qa_segment FROM qa_start FOR qa_end-1);
          EXECUTE source;
        END
        $migration$;
        """
    )


def downgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(
        """
        DO $migration$
        DECLARE
          source text;
          draft_source text;
          preview_source text;
          qa_start integer;
          qa_end integer;
          tail text;
          qa_segment text;
          old_text text;
          new_text text;
        BEGIN
          IF EXISTS(SELECT 1 FROM public.staff_roles WHERE role='template_qa') THEN
            RAISE EXCEPTION 'Revoke template_qa staff assignments before downgrade';
          END IF;
          draft_source := pg_get_functiondef('public.sr_template_draft_service_v33(uuid,bigint,text,jsonb)'::regprocedure);
          old_text := 'IF public.sr_is_staff(CASE WHEN is_read THEN ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''preview_input'' THEN ARRAY[''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE';
          new_text := 'IF public.sr_is_staff(CASE WHEN is_read THEN ARRAY[''operations'',''security_admin'',''superadmin''] ELSE ARRAY[''operations''] END) IS NOT TRUE';
          IF position(old_text IN draft_source)=0 THEN RAISE EXCEPTION 'Unexpected template draft read/preview role guard'; END IF;
          EXECUTE replace(draft_source,old_text,new_text);

          preview_source := pg_get_functiondef('public.sr_template_preview_admit(uuid,bigint,text,text)'::regprocedure);
          old_text := 'IF public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          new_text := 'IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          IF position(old_text IN preview_source)=0 THEN RAISE EXCEPTION 'Unexpected preview admission role guard'; END IF;
          EXECUTE replace(preview_source,old_text,new_text);

          source := pg_get_functiondef('public.sr_template_lifecycle(uuid,bigint,text,jsonb)'::regprocedure);

          old_text := 'ELSE IF public.sr_is_staff(CASE WHEN action=''manual_review_status'' THEN ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''manual_review_decide'' THEN ARRAY[''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          new_text := 'ELSE IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          IF position(old_text IN source)=0 THEN RAISE EXCEPTION 'Unexpected template lifecycle role guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF action NOT IN(''bindings'',''manual_review_status'',''manual_review_decide'') AND NOT EXISTS(SELECT 1 FROM public.template_people) THEN RETURN jsonb_build_object(''error'',''PROVIDER_UNAVAILABLE''); END IF;';
          new_text := 'IF action<>''bindings'' AND NOT EXISTS(SELECT 1 FROM public.template_people) THEN RETURN jsonb_build_object(''error'',''PROVIDER_UNAVAILABLE''); END IF;';
          IF position(old_text IN source)=0 THEN RAISE EXCEPTION 'Unexpected template person availability guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF h IS NULL AND action NOT IN(''bindings'',''bind'',''manual_review_status'',''manual_review_decide'') THEN RETURN NULL; END IF;';
          new_text := 'IF h IS NULL AND action NOT IN(''bindings'',''bind'') THEN RETURN NULL; END IF;';
          IF position(old_text IN source)=0 THEN RAISE EXCEPTION 'Unexpected template human guard'; END IF;
          source := replace(source,old_text,new_text);

          old_text := 'IF action NOT IN(''bind'',''bindings'',''manual_review_status'',''manual_review_decide'') AND assignment IS NULL THEN RETURN NULL; END IF;';
          new_text := 'IF action NOT IN(''bind'',''bindings'') AND assignment IS NULL THEN RETURN NULL; END IF;';
          IF position(old_text IN source)=0 THEN RAISE EXCEPTION 'Unexpected template authority assignment guard'; END IF;
          source := replace(source,old_text,new_text);

          qa_start := position('IF action IN (''manual_review_status'',''manual_review_decide'') THEN' IN source);
          tail := substring(source FROM qa_start);
          qa_end := position('IF action IN (''review_status'',''review_decide'') THEN' IN tail);
          IF qa_start=0 OR qa_end=0 THEN RAISE EXCEPTION 'Manual QA lifecycle branch is missing'; END IF;
          qa_segment := substring(tail FROM 1 FOR qa_end-1);
          old_text := 'ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa'']';
          new_text := 'ARRAY[''operations'',''security_admin'',''superadmin'']';
          IF position(old_text IN qa_segment)=0 THEN RAISE EXCEPTION 'Unexpected manual QA read role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);
          old_text := 'IF public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS NOT TRUE THEN RETURN NULL; END IF;';
          new_text := 'IF public.sr_is_staff(ARRAY[''operations'']) IS NOT TRUE THEN RETURN NULL; END IF;';
          IF position(old_text IN qa_segment)=0 THEN RAISE EXCEPTION 'Unexpected manual QA decision role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);
          old_text := '''can_review'',public.sr_is_staff(ARRAY[''operations'',''template_qa'']) IS TRUE AND NOT EXISTS';
          new_text := '''can_review'',public.sr_is_staff(ARRAY[''operations'']) IS TRUE AND NOT EXISTS';
          IF position(old_text IN qa_segment)=0 THEN RAISE EXCEPTION 'Unexpected manual QA can_review rule'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);
          source := overlay(source PLACING qa_segment FROM qa_start FOR qa_end-1);
          EXECUTE source;
        END
        $migration$;

        ALTER TABLE public.staff_roles DROP CONSTRAINT ck_staff_roles_role;
        ALTER TABLE public.staff_roles ADD CONSTRAINT ck_staff_roles_role
          CHECK(role IN ('owner','support','operations','finance','security_admin','superadmin'));
        """
    )
