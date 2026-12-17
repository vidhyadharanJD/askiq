# AskIQ Admin page

`https://140.245.203.251:8089/admin.html` - key: `grep ASKIQ_ADMIN_KEY /u01/reactJS/askiq/askiq.env`

## 1. Import a CSV as a table
*Import CSV* tab - choose the file, check the table name, pick **Create** (new), **Replace** (drop and reload) or
**Append** (add rows), click *Upload and import*. AskIQ:
- reads the whole file and picks NUMBER / DATE / text per column (Indian dates like `05-07-20` and `01-DEC-2026 00:00:00` are understood;
  codes with leading zeros stay text);
- creates the table in schema `ASKIQ`, loads the rows (rows with the wrong number of columns are skipped and saved in
  `/u01/reactJS/askiq/uploads/<TABLE>.skipped.csv`);
- grants SELECT to the read-only user `ASKIQ_RO` and adds the table to the catalog, ON;
- hides columns that are empty, almost always empty, only links/images, or personal (mobile, phone, email...);
- writes "values: A, B, C" as the meaning of columns with few distinct values.

## 2. Describe the tables (most important for good answers)
*Tables* tab - select a table:
- **What is in this table?** One line: what one row is, e.g. "One row per boutique customer order line (COM), with factory and delivery status".
- **Columns:** write the meaning of the important columns - codes, statuses, units, which date means what.
  Hide columns the AI should not use (hidden columns can never be queried or shown).
- **Chatbot can use this table:** switch OFF tables that are not needed (e.g. the sample AIQ_ tables) - fewer tables and columns = faster and better answers.

## 3. Business notes and joins
*Notes* tab - rules the AI must follow, one per line, e.g.
`Order value = ORDER_VALUE (rupees). Count orders with COUNT(DISTINCT COM_ORDER_NO).`
and how tables link, e.g. `TJD_COM_ORDER_STATUS_V.ORDERED_ITEM_CODE = TJD_ECOM_ITEMS_B.SKU`.

## 4. Examples
*Examples* tab - add real questions with the correct SQL. Click **Test SQL** before saving: it runs exactly as the chatbot
would (read-only, same checks). Put the best examples first - the local model gets the first 3, Claude the first 6.

## 5. Check and improve
*Question log* shows every question, answer and SQL. When an answer is wrong, add a column meaning, a note or an example
that covers it. *Prompt* shows exactly what the AI is told and its size.

## Big files
The page sends the file in small compressed pieces (each under the web server's 64 KB request limit), so no server
change is needed. A 287 MB file is about 2,000 pieces - a few minutes on a normal connection - then the load starts.
