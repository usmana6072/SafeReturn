"""Restore owner access to Template QA review actions.

Revision ID: 0070_restore_owner_template_qa
Revises: 0069_template_qa_role
"""
from alembic import op

revision = "0070_restore_owner_template_qa"
down_revision = "0069_template_qa_role"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='3s'")
    op.execute(
        """
        DO $migration$
        DECLARE
          source text;
          draft_source text;
          preview_source text;
          old_text text;
          new_text text;
          qa_start integer;
          qa_end integer;
          tail text;
          qa_segment text;
        BEGIN
          draft_source := pg_get_functiondef('public.sr_template_draft_service_v33(uuid,bigint,text,jsonb)'::regprocedure);
          old_text := 'ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''preview_input'' THEN ARRAY[''operations'',''template_qa'']';
          new_text := 'ARRAY[''owner'',''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''preview_input'' THEN ARRAY[''owner'',''operations'',''template_qa'']';
          IF length(draft_source)-length(replace(draft_source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected Template QA draft role guard'; END IF;
          EXECUTE replace(draft_source,old_text,new_text);

          preview_source := pg_get_functiondef('public.sr_template_preview_admit(uuid,bigint,text,text)'::regprocedure);
          old_text := 'ARRAY[''operations'',''template_qa'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          new_text := 'ARRAY[''owner'',''operations'',''template_qa'']) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.sr_account_session_state';
          IF length(preview_source)-length(replace(preview_source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected Template QA preview admission guard'; END IF;
          EXECUTE replace(preview_source,old_text,new_text);

          source := pg_get_functiondef('public.sr_template_lifecycle(uuid,bigint,text,jsonb)'::regprocedure);
          old_text := 'ELSE IF public.sr_is_staff(CASE WHEN action=''manual_review_status'' THEN ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''manual_review_decide'' THEN ARRAY[''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          new_text := 'ELSE IF public.sr_is_staff(CASE WHEN action=''manual_review_status'' THEN ARRAY[''owner'',''operations'',''security_admin'',''superadmin'',''template_qa''] WHEN action=''manual_review_decide'' THEN ARRAY[''owner'',''operations'',''template_qa''] ELSE ARRAY[''operations''] END) IS NOT TRUE THEN RETURN NULL; END IF; END IF;';
          IF length(source)-length(replace(source,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected Template QA lifecycle read guard'; END IF;
          source := replace(source,old_text,new_text);

          qa_start := position('IF action IN (''manual_review_status'',''manual_review_decide'') THEN' IN source);
          IF qa_start=0 THEN RAISE EXCEPTION 'Manual QA lifecycle branch is missing'; END IF;
          tail := substring(source FROM qa_start);
          qa_end := position('IF action IN (''review_status'',''review_decide'') THEN' IN tail);
          IF qa_end=0 THEN RAISE EXCEPTION 'Existing review lifecycle anchor is missing'; END IF;
          qa_segment := substring(tail FROM 1 FOR qa_end-1);

          old_text := 'ARRAY[''operations'',''security_admin'',''superadmin'',''template_qa'']';
          new_text := 'ARRAY[''owner'',''operations'',''security_admin'',''superadmin'',''template_qa'']';
          IF length(qa_segment)-length(replace(qa_segment,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'Unexpected manual QA read role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);

          old_text := 'ARRAY[''operations'',''template_qa'']';
          new_text := 'ARRAY[''owner'',''operations'',''template_qa'']';
          IF length(qa_segment)-length(replace(qa_segment,old_text,''))<length(old_text) THEN RAISE EXCEPTION 'Unexpected manual QA decision role guard'; END IF;
          qa_segment := replace(qa_segment,old_text,new_text);

          source := overlay(source PLACING qa_segment FROM qa_start FOR qa_end-1);
          EXECUTE source;
        END
        $migration$;
        """
    )


def downgrade():
    raise RuntimeError("Owner Template QA access must not be removed by downgrade")
