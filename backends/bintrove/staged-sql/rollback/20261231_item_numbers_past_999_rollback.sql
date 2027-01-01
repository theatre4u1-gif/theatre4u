-- UNDO: puts back the function exactly as it was live on BinTrove on Dec 31 2026 (brings the 999 limit back).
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
  result := full_prefix || '-' || LPAD(next_num::text,3,'0');
  WHILE EXISTS (SELECT 1 FROM items WHERE org_id = p_org_id AND display_id = result) LOOP
    next_num := next_num + 1; result := full_prefix || '-' || LPAD(next_num::text,3,'0');
  END LOOP;
  RETURN result;
END $function$
;
