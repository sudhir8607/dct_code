-- SAP data: list names (e.g. 'Postings (claims, expenses, vendor bills)') are longer than 30
ALTER TABLE sap_feed_runs MODIFY feed VARCHAR(80) NOT NULL;
ALTER TABLE sap_feed_runs MODIFY source VARCHAR(80) NOT NULL;
