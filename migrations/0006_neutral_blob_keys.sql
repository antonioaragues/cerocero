-- cerocero — Nombres neutros: los textos originales y el archivo de ediciones pueden estar en
-- cualquier almacén de ficheros (R2, S3, disco), no solo en R2.
ALTER TABLE documents RENAME COLUMN r2_key TO blob_key;
ALTER TABLE editions RENAME COLUMN snapshot_r2_key TO snapshot_blob_key;
