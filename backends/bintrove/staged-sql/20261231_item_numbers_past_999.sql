-- APPLIED Dec 31 2026 (Pacific). BinTrove database only (mdwuholylehviwezmadf), never the schools project.
-- LPAD(x,3) also CUTS longer text: LPAD('1000',3,'0') = '100'. So in a home with 999 or more items the
-- search for a free item number could keep trying used numbers until the time limit, and the add failed.
-- Now pads to 3 digits but never cuts. New numbers only; no existing item is changed.
-- Undo: rollback/20261231_item_numbers_past_999_rollback.sql
CREATE OR REPLACE FUNCTION public.generate_item_display_id(p_org_id uuid, p_category text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE org_prefix text; cat_prefix text; next_num integer; result text; full_prefix text;
BEGIN
  SELECT label_prefix INTO org_prefix FROM orgs WHERE id = p_org_id;
  IF org_prefix IS NULL OR org_prefix = '' THEN org_prefix := 'BIN'; END IF;
  cat_prefix := CASE p_category
    WHEN 'holiday' THEN 'HOLI' WHEN 'kitchen' THEN 'KTCH' WHEN 'tools' THEN 'TOOL'
    WHEN 'clothing' THEN 'CLTH' WHEN 'documents' THEN 'DOCS' WHEN 'electronics' THEN 'ELEC'
    WHEN 'furniture' THEN 'FURN' WHEN 'toys' THEN 'TOYS' WHEN 'garage' THEN 'GRGE'
    WHEN 'storage' THEN 'STOR' ELSE 'ITEM' END;
  full_prefix := org_prefix || '-' || cat_prefix;
  SELECT COUNT(*)+1 INTO next_num FROM items WHERE org_id = p_org_id;
  result := full_prefix || '-' || LPAD(next_num::text,GREATEST(3,length(next_num::text)),'0');
  WHILE EXISTS (SELECT 1 FROM items WHERE org_id = p_org_id AND display_id = result) LOOP
    next_num := next_num + 1; result := full_prefix || '-' || LPAD(next_num::text,GREATEST(3,length(next_num::text)),'0');
  END LOOP;
  RETURN result;
END $function$
;
