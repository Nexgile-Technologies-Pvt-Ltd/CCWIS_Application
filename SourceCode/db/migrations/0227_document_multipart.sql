ALTER TABLE "documents"."document_version" ADD COLUMN "multipart_upload_id" text;
-- CCWIS Field mobile app, resumable uploads (C7, MOB-ATT-06; reviewed): the object store's multipart
-- upload id while a large file arrives in parts. documents.document_version keeps its grants (0155),
-- forced RLS and row audit. drizzle-kit was run on a temporary copy of the migrations holding only
-- the latest snapshot (0226).
