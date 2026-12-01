-- Variants with the same QR symbol size remain distinct order lines by variant.
ALTER TABLE public.order_item_sizes
  DROP CONSTRAINT IF EXISTS order_item_sizes_logical_item_id_size_mm_snapshot_key;
