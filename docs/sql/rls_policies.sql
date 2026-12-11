-- Politique RLS (Row-Level Security) de défense en profondeur pour PostgreSQL 16
-- À appliquer lorsque la connexion applicative définit SET LOCAL app.current_company_id = '<id>'

ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_stores ON stores
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::integer);

CREATE POLICY tenant_isolation_products ON products
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::integer);

CREATE POLICY tenant_isolation_store_stocks ON store_stocks
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::integer);

CREATE POLICY tenant_isolation_stock_movements ON stock_movements
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::integer);

CREATE POLICY tenant_isolation_sales ON sales
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::integer);
