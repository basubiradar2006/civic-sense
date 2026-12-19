# CivicPulse upgrade

## Local checks

Run npm ci, npm run lint, npm test and npm run build in civic_sense_frontend.
Run mvnw.cmd test on Windows or sh mvnw test on Linux in civic_sense_backend.
The backend tests use H2. They do not validate a production PostgreSQL migration.

## Existing installations

1. Back up PostgreSQL and any media bucket. Rotate previously published database and demo passwords, remove unused demo accounts and set CIVIC_JWT_SECRET to a random value of at least 32 bytes. Sessions issued with the previous signing key must sign in again. Keep the demo profile disabled outside local development.
2. Provide the database connection through Spring datasource environment variables. The local override file .local-data/database.properties is ignored by Git and Docker. Avoid sharing it.
3. Apply [V002](scripts/migrations/V002__accountability.sql) on a staging copy of an existing schema. Review locks and test a restore before production. Fresh development installs can use the default Hibernate schema update. Set SPRING_JPA_HIBERNATE_DDL_AUTO=validate when managing an existing production schema with migrations. Use local city time consistently.
4. Deploy both application halves together. Test registration, upload, verification, assignment, completion, sign-off and reopening. The current media signing key is instance-local. Use one backend instance until a shared, separate media key is configured in code. Configure HTTPS and a request limit above 26 MB at the proxy.
5. Existing public URLs still point to their previous host. Inventory complaints.media_url and work_photos.photo_url, migrate and verify the associated objects, then revoke public access. Upgrading the code alone does not privatize those objects.

## Operational limits

* POST /api/evidence accepts a multipart file up to 25 MB. Use the returned reference once in mediaUrl or photoUrls. Unclaimed uploads expire after 24 hours with hourly cleanup. New files live in PostgreSQL. Budget for database size, backups and memory under concurrent uploads. JPEG and PNG get image decoding checks. Other accepted formats have header checks only.
* Signed-in users can request five-minute links to attached evidence, consistent with the shared complaint feed. Anyone holding the link can use it until expiry. Keep query strings out of access logs. Do not upload sensitive personal information.
* GPS checks require a device fix accurate to 100 m within 100 m of a located issue. Client coordinates are self-reported. Older complaints without coordinates skip the distance check. New proof is required after reopening. Earlier history and resolution times cannot be reconstructed.
* Photo review compares a small edge signature against up to 500 recently filed non-pending master reports. Category hints require at least three matching votes and a majority among up to five neighbours. Photos with limited contrast or size are flagged. Similarity does not establish fraud, repair quality or issue identity. Keep human review in place.
* Saved drafts include photos and coordinates in browser storage. Use a trusted device and remove drafts before sharing it. Drafting works while the page remains open offline. Starting the app and submitting require connectivity.
* Analytics use current outcomes for the selected filing period. Ratings reflect primary reports. Use a verified local GeoJSON file for ward breakdowns. Print to PDF or export CSV for Excel. Map playback shows report arrival dates with current statuses.
* Road inspection scores use current filtered reports grouped by road name. They do not measure pavement condition. The 30-day rate divides the last 90 days of matching reports by three. Sparse history, active filters and shared road names can bias this estimate.
