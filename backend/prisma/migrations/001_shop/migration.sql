CREATE TABLE "Account"(id uuid PRIMARY KEY,name text UNIQUE NOT NULL,password text NOT NULL,role text CHECK(role IN ('Owner','Manager','Cashier')),active boolean NOT NULL DEFAULT true);
CREATE TABLE "Session"(token text PRIMARY KEY,"userId" uuid REFERENCES "Account" NOT NULL,expires timestamptz NOT NULL);
CREATE TABLE entity(
 id uuid PRIMARY KEY, kind text NOT NULL, name text NOT NULL, sku text UNIQUE,barcode text UNIQUE,
 active boolean DEFAULT true, price numeric(14,0) DEFAULT 0 CHECK(price>=0), cost numeric(18,4) DEFAULT 0 CHECK(cost>=0),
 stock numeric(15,0) DEFAULT 0 CHECK(stock>=0), info jsonb NOT NULL DEFAULT '{}',
 version integer DEFAULT 1, created timestamptz DEFAULT now(), updated timestamptz DEFAULT now());
CREATE INDEX entity_kind ON entity(kind);
CREATE TABLE document(
 id uuid PRIMARY KEY, number text UNIQUE NOT NULL,kind text NOT NULL, party uuid REFERENCES entity, source uuid REFERENCES document,
 actor uuid REFERENCES "Account", cashier text NOT NULL, created timestamptz DEFAULT clock_timestamp(), day date NOT NULL,due date,
 total numeric(14,0) NOT NULL,tax numeric(14,0) NOT NULL, cogs numeric(14,0) NOT NULL,
 debt numeric(14,0) NOT NULL,cash numeric(14,0) NOT NULL,card numeric(14,0) NOT NULL,bank numeric(14,0) NOT NULL,
 info jsonb NOT NULL);
CREATE INDEX doc_party ON document(party,created);
CREATE INDEX doc_day ON document(day,kind);
CREATE UNIQUE INDEX supplier_reference ON document(party,(info->>'reference')) WHERE kind='Purchase' AND info->>'reference'<>'';
CREATE UNIQUE INDEX one_reversal ON document(source) WHERE kind IN ('Reverse','Clear','Reject');
CREATE TABLE item(id uuid PRIMARY KEY, doc uuid REFERENCES document NOT NULL, product uuid REFERENCES entity NOT NULL,
 original uuid REFERENCES item, name text NOT NULL, qty numeric(15,0) NOT NULL CHECK(qty>0),
 price numeric(14,0) NOT NULL, discount numeric(14,0) NOT NULL, net numeric(14,0) NOT NULL,tax numeric(14,0) NOT NULL,cost numeric(14,0) NOT NULL,
 before numeric(15,0) NOT NULL, after numeric(15,0) NOT NULL, UNIQUE(doc,product));
CREATE INDEX item_product ON item(product);
CREATE TABLE allocation(id uuid PRIMARY KEY,doc uuid REFERENCES document NOT NULL, invoice uuid REFERENCES document NOT NULL,amount numeric(14,0) NOT NULL, UNIQUE(doc,invoice));
CREATE INDEX alloc_invoice ON allocation(invoice);
CREATE TABLE audit(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created timestamptz DEFAULT clock_timestamp(),actor text,action text,record uuid,details jsonb);
CREATE TABLE outbox(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request uuid UNIQUE NOT NULL,actor uuid, digest text, seq bigint UNIQUE NOT NULL,
 payload jsonb NOT NULL, status text DEFAULT 'Pending', retries int DEFAULT 0,error text, created timestamptz DEFAULT clock_timestamp(),attempted timestamptz,retry timestamptz,synced timestamptz);
CREATE INDEX queue ON outbox(seq) WHERE synced IS NULL;
CREATE FUNCTION immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Use a reversal'; END $$;
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON document FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON item FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON allocation FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TRIGGER protect BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION immutable();
