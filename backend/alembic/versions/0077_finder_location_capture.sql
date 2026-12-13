ALTER TABLE public.finder_message_locations ADD COLUMN captured_at timestamptz;

CREATE FUNCTION public.sr_public_submit_finder_message(
    text,text,bytea,bytea,smallint,text,bytea,smallint,text,timestamptz,
    bytea,bytea,numeric,text,timestamptz,text,smallint,text,text,timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE submitted uuid;
BEGIN
    submitted := public.sr_public_submit_finder_message(
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19
    );
    IF $20 IS NOT NULL THEN
        -- On retry the original function returns the QR ID. Match only the
        -- location inserted with the ciphertext generated for this call.
        UPDATE public.finder_message_locations
           SET captured_at=$20
         WHERE finder_message_id=submitted AND captured_at IS NULL
           AND latitude_ciphertext=$11 AND longitude_ciphertext=$12;
    END IF;
    RETURN submitted;
END $$;

REVOKE ALL ON FUNCTION public.sr_public_submit_finder_message(
    text,text,bytea,bytea,smallint,text,bytea,smallint,text,timestamptz,
    bytea,bytea,numeric,text,timestamptz,text,smallint,text,text,timestamptz
) FROM PUBLIC, anon, authenticated, safereturn_worker;

GRANT EXECUTE ON FUNCTION public.sr_public_submit_finder_message(
    text,text,bytea,bytea,smallint,text,bytea,smallint,text,timestamptz,
    bytea,bytea,numeric,text,timestamptz,text,smallint,text,text,timestamptz
) TO safereturn_api;
