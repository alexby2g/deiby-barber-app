# DEIBY BARBER 1.2-alpha — Multimedia
Development only. Public Vercel demo is unchanged.
1. Create a dedicated PRIVATE Cloudflare R2 bucket named deiby-barber-media (or another unique bucket).
2. Create R2 S3 credentials with Object Read & Write permission restricted to this bucket. Do not use an account-wide administrative token.
3. Render service deiby-barber-app > Environment: R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY. Save and deploy; do not commit secrets. Account ID is not the S3 endpoint.
4. In /alpha/ sign in as administrator > Multimedia > upload a non-sensitive test file. Verify gallery via client account, then archive test item and verify hidden from client. No public bucket or browser CORS settings needed because requests go through same-origin Render API.
Formats JPEG, PNG, WebP and MP4; limit 8 MiB each; at most 2 simultaneous uploads per server. This is a development limit, not full video streaming. File signatures are preliminary validation, not antivirus scanning. Archive changes visibility; storage remains until separate retention/deletion workflow is authorized.
Run npm install and npm run check from backend. Tests mock middleware and DB; no live account or booking test yet. R2 not configured by default, gallery lists metadata but uploading/reading returns 503. Need end-to-end tests with private bucket and approved media before real operation. Do not use personal customer media without consent.
