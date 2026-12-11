SET LOCAL search_path TO {{schema}};

CREATE TABLE zip_daily_volumes (
  report_date date NOT NULL,
  station_code text NOT NULL CHECK (station_code ~ '^[A-Z]{3}\d{2}$'),
  postal_code text NOT NULL CHECK (postal_code ~ '^\d{5}$'),
  total_pieces int NOT NULL CHECK (total_pieces >= 0),
  delivered int CHECK (delivered >= 0),
  exception_pieces int CHECK (exception_pieces >= 0),
  in_delivery int CHECK (in_delivery >= 0),
  delivery_rate numeric,
  exception_rate numeric,
  main_dsp text,
  main_dsp_pieces int,
  dsp_count int,
  run_time_raw text,
  imported_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_date, station_code, postal_code)
);
CREATE VIEW v_zip_daily_volume_latest AS
  SELECT * FROM zip_daily_volumes
  WHERE report_date = (SELECT max(report_date) FROM zip_daily_volumes);
REVOKE ALL ON zip_daily_volumes, v_zip_daily_volume_latest FROM PUBLIC;
GRANT SELECT ON v_zip_daily_volume_latest TO {{reader_role}};
GRANT SELECT, INSERT, UPDATE ON zip_daily_volumes TO {{quotation_role}};
