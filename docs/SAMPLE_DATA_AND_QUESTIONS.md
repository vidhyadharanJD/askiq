# AskIQ sample data and questions

The sample data is a **fictional** jewellery retail chain, created in schema `ASKIQ` on the OCTANE ATP by
`setup.js ddl`. It is only for testing AskIQ. When the real APEX tables are ready, we point AskIQ at them by
adding a new catalog file (see "Moving to your real tables").

Data: 1 Jul 2025 to 15 Dec 2026 · 12 stores · 33 products · 1,200 customers · 61 staff · ~18,600 invoices ·
~25,000 invoice lines · daily gold rates · monthly store targets · current stock.

## Tables

| Table | What it holds | Key columns |
|---|---|---|
| `AIQ_STORES` | 12 stores (Chennai x3, Madurai, Coimbatore x2, Trichy, Bengaluru, Hyderabad, Kochi, Mumbai, Pune) | STORE_CODE, STORE_NAME, CITY, STATE, REGION (SOUTH/WEST), STORE_TYPE (FLAGSHIP/STANDARD/MALL), OPENED_ON, IS_ACTIVE |
| `AIQ_PRODUCTS` | Product master | PRODUCT_CODE, PRODUCT_NAME, CATEGORY (CHAIN/BANGLE/NECKLACE/RING/EARRING/PENDANT/COIN), METAL (GOLD/DIAMOND/PLATINUM/SILVER), PURITY, AVG_WEIGHT_G, MAKING_CHARGE_PCT, MRP, LAUNCHED_ON |
| `AIQ_CUSTOMERS` | Registered customers | CUSTOMER_ID, CUSTOMER_NAME, GENDER, CITY, LOYALTY_TIER (NONE/SILVER/GOLD/PLATINUM), JOINED_ON, HOME_STORE_CODE |
| `AIQ_STAFF` | Store employees | STAFF_ID, STAFF_NAME, STORE_CODE, STAFF_ROLE (STORE_MANAGER/SALES_EXEC/CASHIER), JOINED_ON, LEFT_ON |
| `AIQ_GOLD_RATES` | Daily gold rate per gram | RATE_DATE, RATE_24K_PER_G, RATE_22K_PER_G, RATE_18K_PER_G |
| `AIQ_SALES` | Invoice header | SALE_ID, INVOICE_NO, SALE_DATE, STORE_CODE, CUSTOMER_ID (null = walk-in), STAFF_ID, GROSS_AMOUNT, DISCOUNT_AMOUNT, NET_AMOUNT, PAYMENT_MODE (UPI/CARD/CASH/GOLD_EXCHANGE/EMI), STATUS (COMPLETED/RETURNED) |
| `AIQ_SALE_LINES` | Invoice items | SALE_ID, LINE_NO, PRODUCT_CODE, QTY, WEIGHT_G, RATE_PER_G, LINE_AMOUNT |
| `AIQ_STOCK` | Current stock | STORE_CODE, PRODUCT_CODE, QTY_ON_HAND, REORDER_LEVEL, LAST_UPDATED |
| `AIQ_STORE_TARGETS` | Monthly target per store | STORE_CODE, TARGET_MONTH ('YYYY-MM'), TARGET_AMOUNT |
| `AIQ_MONTHLY_STORE_SALES_V` (view) | Monthly sales per store with target and achievement % | STORE_CODE, STORE_NAME, REGION, SALE_MONTH, INVOICES, NET_SALES, TARGET_AMOUNT, ACHIEVEMENT_PCT |

## Stories hidden in the data (good for testing "analysis")

- **Madurai (MDU01) dropped ~40-50% from September 2026**, mostly in gold chains and bangles. Its top
  salesperson left on 31 Aug 2026; the replacement joined 6 Oct 2026 and is slower. Its targets stayed at the old level.
- **Coimbatore Brookefields Mall (CBE02) opened 15 Mar 2026** and has been growing every month.
- **Bengaluru (BLR01) sells about 3x more diamond** than the other stores.
- **Festive peak in Oct-Nov** (gold coins jump), wedding months Jan-Feb and Apr-May, slow Jun-Aug.
- **Gold rate rises** through the period, so sales value grows faster than grams sold.
- About **2% of invoices are returns**; about **10% of stock lines are below reorder level**.
- December 2026 is a **partial month** (data ends 15 Dec).

## Sample questions

**Simple (one query)**
1. What were total sales last month by store?
2. How many invoices did Chennai T Nagar have in November 2026?
3. Which stores missed their target in November 2026?
4. What is the average ticket size per store this financial year?
5. Which products are below reorder level in Madurai?
6. Top 10 customers by purchase value.
7. What was the 22K gold rate on 1 Oct 2026?
8. How many staff work in each store?

**Comparison and trends**
9. Compare October 2026 sales with October 2025 for every store.
10. Monthly sales trend for the Coimbatore mall store since it opened.
11. Which payment modes are growing this year compared with last year?
12. What share of sales is diamond in each store?
13. Which category sold the most grams of gold during Diwali month?
14. Region-wise sales for this financial year.

**Analysis (the model should run several queries)**
15. Why did Madurai sales drop in the last 3 months?
16. Which store is performing best against target this year, and why?
17. Is the gold rate increase affecting how many grams we sell?
18. Which salespeople should we reward this quarter?
19. Are loyalty customers spending more than walk-in customers?
20. What should we restock first before the wedding season?

**Follow-ups (ask after the previous answer)**
21. "And for last year?"
22. "Show only the South region."
23. "Which products caused it?"

## Moving to your real tables

1. Create a read-only user in the database where the APEX app's tables are, and grant it SELECT on only the
   tables/views the chatbot may use.
2. Add `catalog/<app>.json` in this repo, in the same format as `catalog/demo.json`: tables, columns with short
   meanings (codes, statuses, units), joins, business notes and 5-10 example questions with SQL. Good notes and
   examples matter more than anything else for answer quality.
3. In `askiq.env` set `ASKIQ_CATALOG`, `DATA_DB_USER`, `DATA_DB_PASSWORD`, `DATA_DB_CONNECT_STRING`
   (`host:1521/service` for DBCS), `DATA_DB_CONFIG_DIR=` (empty for DBCS) and `DATA_SCHEMA`, then `pm2 restart askiq`.
