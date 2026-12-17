/* Sample data for testing AskIQ: a FICTIONAL jewellery retail chain (stores, products, customers, staff, sales,
   stock, gold rates, monthly targets). Deterministic (same data every time) and built with patterns worth
   analysing:
   - festive peaks (Oct-Nov), wedding season (Jan-Feb, Apr-May), slow monsoon months (Jun-Aug)
   - MDU01 Madurai drops ~35% from Sep 2026, mostly in chains and bangles (a staff member left)
   - CBE02 Coimbatore Mall opened 15 Mar 2026 and is ramping up
   - BLR01 Bengaluru sells far more diamond than other stores
   - gold rate rises through the period; ~2% of invoices are returns; some stock below reorder level */

const DDL = [
  `CREATE TABLE aiq_stores (
     store_code VARCHAR2(10) PRIMARY KEY, store_name VARCHAR2(100) NOT NULL, city VARCHAR2(50), state VARCHAR2(50),
     region VARCHAR2(10), store_type VARCHAR2(20), opened_on DATE, is_active CHAR(1) DEFAULT 'Y')`,
  `CREATE TABLE aiq_products (
     product_code VARCHAR2(20) PRIMARY KEY, product_name VARCHAR2(120) NOT NULL, category VARCHAR2(20), metal VARCHAR2(20),
     purity VARCHAR2(10), avg_weight_g NUMBER(10,3), making_charge_pct NUMBER(5,2), mrp NUMBER(12,2), launched_on DATE)`,
  `CREATE TABLE aiq_customers (
     customer_id NUMBER PRIMARY KEY, customer_name VARCHAR2(100), gender CHAR(1), city VARCHAR2(50),
     loyalty_tier VARCHAR2(10), joined_on DATE, home_store_code VARCHAR2(10))`,
  `CREATE TABLE aiq_staff (
     staff_id NUMBER PRIMARY KEY, staff_name VARCHAR2(100), store_code VARCHAR2(10), staff_role VARCHAR2(20),
     joined_on DATE, left_on DATE)`,
  `CREATE TABLE aiq_gold_rates (
     rate_date DATE PRIMARY KEY, rate_24k_per_g NUMBER(10,2), rate_22k_per_g NUMBER(10,2), rate_18k_per_g NUMBER(10,2))`,
  `CREATE TABLE aiq_sales (
     sale_id NUMBER PRIMARY KEY, invoice_no VARCHAR2(20), sale_date DATE NOT NULL, store_code VARCHAR2(10) NOT NULL,
     customer_id NUMBER, staff_id NUMBER, gross_amount NUMBER(14,2), discount_amount NUMBER(14,2), net_amount NUMBER(14,2),
     payment_mode VARCHAR2(20), status VARCHAR2(10))`,
  `CREATE TABLE aiq_sale_lines (
     sale_id NUMBER NOT NULL, line_no NUMBER NOT NULL, product_code VARCHAR2(20) NOT NULL, qty NUMBER,
     weight_g NUMBER(10,3), rate_per_g NUMBER(10,2), line_amount NUMBER(14,2),
     CONSTRAINT aiq_sale_lines_pk PRIMARY KEY (sale_id, line_no))`,
  `CREATE TABLE aiq_stock (
     store_code VARCHAR2(10) NOT NULL, product_code VARCHAR2(20) NOT NULL, qty_on_hand NUMBER, reorder_level NUMBER,
     last_updated DATE, CONSTRAINT aiq_stock_pk PRIMARY KEY (store_code, product_code))`,
  `CREATE TABLE aiq_store_targets (
     store_code VARCHAR2(10) NOT NULL, target_month VARCHAR2(7) NOT NULL, target_amount NUMBER(14,2),
     CONSTRAINT aiq_store_targets_pk PRIMARY KEY (store_code, target_month))`,
  'CREATE INDEX aiq_sales_date_ix ON aiq_sales (sale_date, store_code)',
  'CREATE INDEX aiq_sale_lines_prod_ix ON aiq_sale_lines (product_code)',
];

const VIEW = `CREATE OR REPLACE VIEW aiq_monthly_store_sales_v AS
SELECT s.store_code, st.store_name, st.region, TO_CHAR(TRUNC(s.sale_date, 'MM'), 'YYYY-MM') AS sale_month,
       COUNT(*) AS invoices, SUM(s.net_amount) AS net_sales, t.target_amount,
       ROUND(100 * SUM(s.net_amount) / NULLIF(t.target_amount, 0), 1) AS achievement_pct
  FROM aiq_sales s
  JOIN aiq_stores st ON st.store_code = s.store_code
  LEFT JOIN aiq_store_targets t ON t.store_code = s.store_code AND t.target_month = TO_CHAR(TRUNC(s.sale_date, 'MM'), 'YYYY-MM')
 WHERE s.status = 'COMPLETED'
 GROUP BY s.store_code, st.store_name, st.region, TRUNC(s.sale_date, 'MM'), t.target_amount`;

const OBJECTS = ['AIQ_STORES', 'AIQ_PRODUCTS', 'AIQ_CUSTOMERS', 'AIQ_STAFF', 'AIQ_GOLD_RATES', 'AIQ_SALES', 'AIQ_SALE_LINES',
  'AIQ_STOCK', 'AIQ_STORE_TARGETS', 'AIQ_MONTHLY_STORE_SALES_V'];

/* ------------------------------------------------------------------ generator */
function rng(seed) {                       // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const START = new Date(Date.UTC(2025, 6, 1));   // 1 Jul 2025
const END = new Date(Date.UTC(2026, 11, 15));   // 15 Dec 2026 (data up to here)
const day = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const ymd = (d) => d.toISOString().slice(0, 10);
const ym = (d) => d.toISOString().slice(0, 7);
const r2 = (n) => Math.round(n * 100) / 100;

const STORES = [
  ['CHN01', 'Chennai T Nagar', 'Chennai', 'Tamil Nadu', 'SOUTH', 'FLAGSHIP', '2015-04-10', 2.6],
  ['CHN02', 'Chennai Anna Nagar', 'Chennai', 'Tamil Nadu', 'SOUTH', 'STANDARD', '2018-08-22', 1.5],
  ['CHN03', 'Chennai Phoenix Mall', 'Chennai', 'Tamil Nadu', 'SOUTH', 'MALL', '2021-11-05', 1.1],
  ['MDU01', 'Madurai Town Hall Road', 'Madurai', 'Tamil Nadu', 'SOUTH', 'STANDARD', '2017-02-14', 1.3],
  ['CBE01', 'Coimbatore RS Puram', 'Coimbatore', 'Tamil Nadu', 'SOUTH', 'STANDARD', '2016-06-01', 1.4],
  ['CBE02', 'Coimbatore Brookefields Mall', 'Coimbatore', 'Tamil Nadu', 'SOUTH', 'MALL', '2026-03-15', 1.0],
  ['TRY01', 'Trichy Chathiram', 'Tiruchirappalli', 'Tamil Nadu', 'SOUTH', 'STANDARD', '2019-01-20', 1.0],
  ['BLR01', 'Bengaluru Jayanagar', 'Bengaluru', 'Karnataka', 'SOUTH', 'FLAGSHIP', '2016-10-12', 2.2],
  ['HYD01', 'Hyderabad Banjara Hills', 'Hyderabad', 'Telangana', 'SOUTH', 'FLAGSHIP', '2017-09-09', 1.9],
  ['KOC01', 'Kochi MG Road', 'Kochi', 'Kerala', 'SOUTH', 'STANDARD', '2020-03-03', 1.2],
  ['MUM01', 'Mumbai Dadar', 'Mumbai', 'Maharashtra', 'WEST', 'STANDARD', '2019-07-18', 1.6],
  ['PUN01', 'Pune FC Road', 'Pune', 'Maharashtra', 'WEST', 'MALL', '2022-05-25', 0.9],
];

// category, metal, purity, names, weight range, making %, mrp (non-gold), weight in sales mix
const PRODUCT_TYPES = [
  ['CHAIN', 'GOLD', '22K', ['Rope Chain', 'Box Chain', 'Kerala Chain', 'Singapore Chain', 'Curb Chain'], [8, 40], 10, null, 18],
  ['BANGLE', 'GOLD', '22K', ['Plain Bangle', 'Kada Bangle', 'Antique Bangle', 'Temple Bangle'], [12, 45], 12, null, 15],
  ['NECKLACE', 'GOLD', '22K', ['Temple Necklace', 'Haram Long Necklace', 'Choker Necklace', 'Lakshmi Coin Necklace'], [25, 90], 14, null, 10],
  ['RING', 'GOLD', '22K', ['Daily Wear Ring', 'Couple Band Ring', 'Navaratna Ring'], [3, 9], 11, null, 14],
  ['EARRING', 'GOLD', '22K', ['Jhumka Earring', 'Stud Earring', 'Chandbali Earring'], [4, 15], 13, null, 13],
  ['PENDANT', 'GOLD', '18K', ['Heart Pendant', 'Initial Pendant'], [2, 6], 12, null, 6],
  ['COIN', 'GOLD', '24K', ['Lakshmi Gold Coin 4g', 'Gold Coin 8g', 'Gold Coin 10g'], [4, 10], 3, null, 9],
  ['RING', 'DIAMOND', '18K', ['Solitaire Diamond Ring', 'Diamond Band Ring', 'Cluster Diamond Ring'], [3, 6], 0, [45000, 260000], 6],
  ['EARRING', 'DIAMOND', '18K', ['Diamond Stud Earring', 'Diamond Drop Earring'], [3, 7], 0, [38000, 180000], 4],
  ['NECKLACE', 'DIAMOND', '18K', ['Diamond Necklace Set'], [18, 35], 0, [250000, 900000], 1],
  ['RING', 'PLATINUM', 'PT950', ['Platinum Couple Band'], [5, 9], 0, [42000, 95000], 2],
  ['CHAIN', 'SILVER', '925', ['Silver Anklet Pair', 'Silver Chain'], [20, 60], 0, [2500, 9000], 2],
];

const SEASON = { 1: 1.1, 2: 1.15, 3: 0.85, 4: 1.25, 5: 1.2, 6: 0.8, 7: 0.75, 8: 0.85, 9: 0.95, 10: 1.35, 11: 1.45, 12: 1.1 };
const FIRST = ['Arun', 'Priya', 'Karthik', 'Divya', 'Suresh', 'Lakshmi', 'Vijay', 'Meena', 'Ramesh', 'Anitha', 'Prakash', 'Kavya', 'Senthil', 'Revathi',
  'Ganesh', 'Deepa', 'Mohan', 'Sangeetha', 'Rajesh', 'Nithya', 'Balaji', 'Swathi', 'Hari', 'Janani', 'Manoj', 'Keerthana', 'Ashok', 'Pooja', 'Naveen', 'Sowmya',
  'Imran', 'Ayesha', 'Joseph', 'Mary', 'Rahul', 'Sneha', 'Amit', 'Neha', 'Vikram', 'Asha'];
const LAST = ['Kumar', 'Raman', 'Subramanian', 'Iyer', 'Pillai', 'Nair', 'Reddy', 'Rao', 'Krishnan', 'Natarajan', 'Sundaram', 'Menon', 'Shetty', 'Patil',
  'Deshmukh', 'Joshi', 'Khan', 'Thomas', 'Varghese', 'Murugan'];

function generate(seed = 20261217) {
  const rand = rng(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = (a, b) => a + rand() * (b - a);
  const weighted = (items, w) => { let x = rand() * w.reduce((s, v) => s + v, 0); for (let i = 0; i < items.length; i += 1) { x -= w[i]; if (x <= 0) return items[i]; } return items[items.length - 1]; };

  const stores = STORES.map(([code, name, city, state, region, type, opened]) => ({
    store_code: code, store_name: name, city, state, region, store_type: type, opened_on: new Date(`${opened}T00:00:00Z`), is_active: 'Y',
  }));
  const storeWeight = Object.fromEntries(STORES.map((s) => [s[0], s[7]]));

  const products = [];
  const mixWeight = [];
  let pn = 0;
  for (const [cat, metal, purity, names, [wmin, wmax], making, mrp, share] of PRODUCT_TYPES) {
    names.forEach((nm) => {
      pn += 1;
      const code = `${metal.slice(0, 2)}-${cat.slice(0, 3)}-${String(pn).padStart(3, '0')}`;
      products.push({
        product_code: code, product_name: `${nm}${metal === 'GOLD' ? ` ${purity}` : ''}`, category: cat, metal, purity,
        avg_weight_g: r2(between(wmin, wmax)), making_charge_pct: making, mrp: mrp ? Math.round(between(mrp[0], mrp[1]) / 100) * 100 : null,
        launched_on: new Date(Date.UTC(2023 + Math.floor(rand() * 3), Math.floor(rand() * 12), 1)),
      });
      mixWeight.push(share / names.length);
    });
  }

  // gold rates: daily, rising with noise
  const rates = [];
  const rateOn = {};
  let r24 = 9950;
  for (let d = new Date(START); d <= END; d = new Date(d.getTime() + 86400000)) {
    r24 = r24 * (1 + 0.0006 + (rand() - 0.5) * 0.01);
    const row = { rate_date: day(d), rate_24k_per_g: r2(r24), rate_22k_per_g: r2(r24 * 0.916), rate_18k_per_g: r2(r24 * 0.75) };
    rates.push(row);
    rateOn[ymd(d)] = row;
  }

  // staff: manager + 2-4 sales execs + cashier per store; MDU01's top seller leaves 31 Aug 2026
  const staff = [];
  let sid = 1000;
  const sellers = {};
  for (const s of stores) {
    sellers[s.store_code] = [];
    const add = (role, joined, left = null) => {
      sid += 1;
      const p = { staff_id: sid, staff_name: `${pick(FIRST)} ${pick(LAST)}`, store_code: s.store_code, staff_role: role, joined_on: joined, left_on: left };
      staff.push(p);
      return p;
    };
    const open = s.opened_on > START ? s.opened_on : new Date(Date.UTC(2023, Math.floor(rand() * 12), 1));
    add('STORE_MANAGER', open);
    const n = s.store_type === 'FLAGSHIP' ? 4 : s.store_type === 'MALL' ? 2 : 3;
    for (let i = 0; i < n; i += 1) {
      const left = s.store_code === 'MDU01' && i === 0 ? new Date(Date.UTC(2026, 7, 31)) : null;
      const p = add('SALES_EXEC', open, left);
      sellers[s.store_code].push({ p, skill: i === 0 ? 1.8 : between(0.7, 1.2) });
    }
    if (s.store_code === 'MDU01') {     // replacement joins Oct 2026, slow to start
      const p = add('SALES_EXEC', new Date(Date.UTC(2026, 9, 6)));
      sellers.MDU01.push({ p, skill: 0.6 });
    }
    add('CASHIER', open);
  }

  // customers
  const customers = [];
  const custByStore = {};
  for (let i = 1; i <= 1200; i += 1) {
    const st = weighted(stores, stores.map((s) => storeWeight[s.store_code]));
    const c = {
      customer_id: 50000 + i, customer_name: `${pick(FIRST)} ${pick(LAST)}`, gender: rand() < 0.62 ? 'F' : 'M', city: st.city,
      loyalty_tier: weighted(['NONE', 'SILVER', 'GOLD', 'PLATINUM'], [45, 30, 18, 7]),
      joined_on: new Date(Date.UTC(2019 + Math.floor(rand() * 7), Math.floor(rand() * 12), 1 + Math.floor(rand() * 27))), home_store_code: st.store_code,
    };
    if (c.joined_on > END) c.joined_on = new Date(Date.UTC(2026, 0, 10));
    customers.push(c);
    (custByStore[st.store_code] = custByStore[st.store_code] || []).push(c);
  }

  // sales
  const sales = [];
  const lines = [];
  let saleId = 700000;
  const invSeq = {};
  for (let d = new Date(START); d <= END; d = new Date(d.getTime() + 86400000)) {
    const m = d.getUTCMonth() + 1;
    const dow = d.getUTCDay();
    const dayFactor = (dow === 0 || dow === 6 ? 1.35 : 1) * SEASON[m];
    for (const s of stores) {
      if (d < s.opened_on) continue;
      let w = storeWeight[s.store_code] * dayFactor;
      if (s.store_code === 'CBE02') w *= Math.min(1, 0.35 + (d - s.opened_on) / (86400000 * 240));
      if (s.store_code === 'MDU01' && d >= new Date(Date.UTC(2026, 8, 1))) w *= 0.5;
      const n = Math.floor(w * 1.6 + rand() * 1.5);
      const active = sellers[s.store_code].filter((x) => (!x.p.left_on || d <= x.p.left_on) && d >= x.p.joined_on);
      for (let k = 0; k < n; k += 1) {
        saleId += 1;
        const fy = m >= 4 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
        const key = `${s.store_code}${fy}`;
        invSeq[key] = (invSeq[key] || 0) + 1;
        const seller = active.length ? weighted(active, active.map((x) => x.skill)).p : null;
        const pool = custByStore[s.store_code] || customers;
        const cust = rand() < 0.15 ? null : pick(pool);
        const rate = rateOn[ymd(d)];
        const nLines = weighted([1, 2, 3], [72, 22, 6]);
        let gross = 0;
        const myLines = [];
        for (let ln = 1; ln <= nLines; ln += 1) {
          let pw = mixWeight.slice();
          if (s.store_code === 'BLR01') pw = pw.map((v, i) => (products[i].metal === 'DIAMOND' ? v * 3.2 : v));
          if (s.store_code === 'MDU01' && d >= new Date(Date.UTC(2026, 8, 1))) pw = pw.map((v, i) => (['CHAIN', 'BANGLE'].includes(products[i].category) && products[i].metal === 'GOLD' ? v * 0.25 : v));
          if (m === 10 || m === 11) pw = pw.map((v, i) => (products[i].category === 'COIN' ? v * 2.2 : v));
          const p = weighted(products, pw);
          const qty = p.category === 'COIN' ? weighted([1, 2, 5], [70, 22, 8]) : 1;
          const wt = r2(p.avg_weight_g * between(0.8, 1.2) * qty);
          let perG = null;
          let amt;
          if (p.metal === 'GOLD') {
            perG = p.purity === '24K' ? rate.rate_24k_per_g : p.purity === '18K' ? rate.rate_18k_per_g : rate.rate_22k_per_g;
            amt = wt * perG * (1 + p.making_charge_pct / 100) * 1.03;          // + 3% GST
          } else {
            amt = p.mrp * qty * between(0.92, 1.08) * (p.metal === 'DIAMOND' ? 1 + (rate.rate_18k_per_g / 7460 - 1) * 0.3 : 1);
          }
          amt = r2(amt);
          gross += amt;
          myLines.push({ sale_id: saleId, line_no: ln, product_code: p.product_code, qty, weight_g: wt, rate_per_g: perG, line_amount: amt });
        }
        const tier = cust ? cust.loyalty_tier : 'NONE';
        const discPct = { NONE: 0, SILVER: 0.5, GOLD: 1, PLATINUM: 2 }[tier] + (m === 10 || m === 11 ? 1 : 0) + (rand() < 0.1 ? 2 : 0);
        const disc = r2(gross * discPct / 100);
        sales.push({
          sale_id: saleId, invoice_no: `${s.store_code}/${String(fy).slice(2)}-${String(invSeq[key]).padStart(5, '0')}`, sale_date: day(d), store_code: s.store_code,
          customer_id: cust ? cust.customer_id : null, staff_id: seller ? seller.staff_id : null, gross_amount: r2(gross), discount_amount: disc,
          net_amount: r2(gross - disc), payment_mode: weighted(['UPI', 'CARD', 'CASH', 'GOLD_EXCHANGE', 'EMI'], [34, 30, 10, 20, 6]),
          status: rand() < 0.02 ? 'RETURNED' : 'COMPLETED',
        });
        lines.push(...myLines);
      }
    }
  }

  // targets: expected monthly sales * 1.08 with noise
  const targets = [];
  const monthly = {};
  for (const s of sales) if (s.status === 'COMPLETED') { const k = `${s.store_code}|${ym(s.sale_date)}`; monthly[k] = (monthly[k] || 0) + s.net_amount; }
  for (const s of stores) {
    for (let d = new Date(START); d <= END; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
      if (Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) < s.opened_on) continue;
      const k = `${s.store_code}|${ym(d)}`;
      let base = monthly[k] || 0;
      if (ym(d) === ym(END)) base *= 31 / END.getUTCDate();                 // current month: full-month target
      if (s.store_code === 'MDU01' && d >= new Date(Date.UTC(2026, 8, 1))) base /= 0.5; // target kept at old level
      if (!base) continue;
      targets.push({ store_code: s.store_code, target_month: ym(d), target_amount: Math.round(base * between(0.98, 1.18) / 1000) * 1000 });
    }
  }

  // stock
  const stock = [];
  for (const s of stores) {
    for (const p of products) {
      const reorder = p.metal === 'GOLD' ? (s.store_type === 'FLAGSHIP' ? 6 : 3) : 2;
      let q = Math.floor(between(reorder * 0.6, reorder * 4));
      if (rand() < 0.1) q = Math.floor(rand() * reorder);
      stock.push({ store_code: s.store_code, product_code: p.product_code, qty_on_hand: q, reorder_level: reorder, last_updated: day(new Date(END.getTime() - Math.floor(rand() * 5) * 86400000)) });
    }
  }

  return { stores, products, customers, staff, rates, sales, lines, targets, stock };
}

/* Insert order (parents first) and table for each data set. */
const LOAD = [
  ['aiq_stores', 'stores'], ['aiq_products', 'products'], ['aiq_customers', 'customers'], ['aiq_staff', 'staff'],
  ['aiq_gold_rates', 'rates'], ['aiq_sales', 'sales'], ['aiq_sale_lines', 'lines'], ['aiq_store_targets', 'targets'], ['aiq_stock', 'stock'],
];

module.exports = { DDL, VIEW, OBJECTS, LOAD, generate };
