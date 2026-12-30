# Rivixa ERP

A medical field workspace built with Next.js, Spring Boot and PostgreSQL. The ERP owns employee accounts, reporting, approvals and stored slides. A second Spring Boot application handles image validation and preview generation.

[Open the live demo](https://rivixa-erp.vercel.app/) · [Build checks](https://github.com/vivekgotstack/RivixaERP/actions/workflows/verify.yml)

The demo has shared, fictional accounts. Do not enter real information. The API may need a minute to wake up. Restarts reset the demo.

## Try the field workflow

1. Choose **Medical rep** and sign in with the prefilled password. Open **Follow-ups** to see a late task, one due today and an upcoming one. Select a customer name for their visit history.
2. Reschedule a task or complete it. Open **Completed** to undo a completion. The original submitted visit keeps its original date and notes.
3. On **My day**, log a visit. Optionally select **Add follow-up**, write the next step and choose a date. The task appears when you submit the daily report. Submitting locks that day for everyone using this demo account.
4. Sign in as **Manager** to review claims and compare your team's coverage on **Dashboard**.

## How a visit becomes a follow-up

- [ReportDialog](frontend/src/features/field/report-dialog.tsx) collects the next step. [Workspace](frontend/src/features/field/workspace.tsx) keeps the latest report version, and [api.ts](frontend/src/features/field/api.ts) sends it with the CSRF token.
- [ReportService](backend/src/main/java/com/rivixa/erp/reporting/ReportService.java) checks customer ownership, approved leave and the draft version. [VisitChanges](backend/src/main/java/com/rivixa/erp/reporting/VisitChanges.java) compares customer and time keys. Changing one note in a 100-visit draft now updates one visit row. The previous implementation deleted 100 rows and inserted 100 again.
- On submission, a synchronous Spring event invokes [FollowUpService](backend/src/main/java/com/rivixa/erp/followup/FollowUpService.java) inside the report transaction. Both writes commit together. The database allows one task per visit. A stale edit returns HTTP 409.
- [Visit history](frontend/src/features/followup/history.tsx) reads ten submitted visits per page. A date and time cursor distinguishes multiple visits on the same day.
- [FollowUpApiTest](backend/src/test/java/com/rivixa/erp/FollowUpApiTest.java) covers ownership, page boundaries and stale updates. [VisitChangesTest](backend/src/test/java/com/rivixa/erp/reporting/VisitChangesTest.java) checks the write counts at the report limit.

## Reproduce the report benchmark

After installing frontend dependencies, run `npm --prefix frontend run bench:reports`. It uses the actual [summary function](frontend/src/features/insights/summary.ts) and a fixed, synthetic month for 60 reps with 12,000 visits. It checks totals and prints a checksum across every report table.

On one local Node 24.19 run, median calculation time fell from **247.3 ms to 55.2 ms** across 11 samples after three warmups. Both versions produced the same checksum. Indexing expenses, approved leave and planned visits by rep and day removed repeated scans. This measures in-memory calculations only. It excludes network, database and rendering time. Timing varies by machine.

## Run on Windows

Use a JDK that supports Java 21 and Node 24. From the project root in PowerShell, run

```powershell
.\dev.cmd
```

Open the web URL printed by the launcher. The defaults are [Rivixa](http://127.0.0.1:3100), [ERP health](http://127.0.0.1:8180/actuator/health) and [media health](http://127.0.0.1:8220/actuator/health). The launcher chooses nearby ports if these are busy, installs missing frontend packages and sets a fresh service credential. Stop the three processes with Ctrl+C in their terminals. No cloud account or Docker setup is needed for the demo.

The default demo uses in-memory H2. Restarting the ERP clears demo data. Both demo profiles use fictional employees and HTTP cookies. Never use them for real employee records.

1. Choose **Medical rep**. Log a visit, edit its details and submit the daily report. Submitted reports are locked. For an empty day, choose **Record office day** to report non-field work.
2. In **Tour plan**, select a date, a town and planned customers. Save the day before submitting the month.
3. Use **Expenses** to submit individual claims or send a month’s drafts together. Use **Leave** for a leave request. Approved leave blocks daily reports for those dates.
4. Sign out and choose **Manager**. Open **Approvals** to approve or return a submission with feedback. The demo manager also has administrator access on a fresh database.
5. Open **Employees** to add a rep. Use **Sign in with employee ID** on the demo login screen to try the new account. The first login requires a password change. Select your initials to change your password later.

## Keep local data

To use the development PostgreSQL 17 database, run these commands in a fresh PowerShell window from the root.

```powershell
docker compose up -d --wait db
$env:SPRING_PROFILES_ACTIVE = 'local'
.\dev.cmd
```

The database uses a named volume and listens only on 127.0.0.1 port 55432. Use a separate database for testing. To return to the in-memory demo, clear the profile setting or use a fresh terminal.

## Render and Vercel

Use a Docker web service on Render with root `backend`, Dockerfile path `./Dockerfile`, build context `.` and health check `/actuator/health`. Leave Docker Command empty. Both images listen on `0.0.0.0` using Render's `PORT` or 10000.

- **Production** is the backend image default. Set `RIVIXA_DB_URL=jdbc:postgresql://HOST:5432/DATABASE`, `RIVIXA_DB_USER` and `RIVIXA_DB_PASSWORD` from your PostgreSQL database. Use the internal host for a Render database in the same region and workspace. For a new database set `RIVIXA_BOOTSTRAP_PASSWORD` to a unique temporary password of at least 12 characters and at most 72 UTF-8 bytes. Change it at first login as `admin`, then remove the variable.
- **Disposable demo** requires only `SPRING_PROFILES_ACTIVE=demo`. Anyone with the URL can use the demo accounts. Data resets on restart. Never enter real records or attach production secrets to this service.
- **Vercel** needs `RIVIXA_API_URL=https://YOUR-ERP-SERVICE.onrender.com` without a trailing slash or `/api`. Redeploy the frontend after setting it. Keep database and media credentials off Vercel.
- **Visual aid uploads** require a second Docker service with root `media-service` and the same path and context. Prefer a private service in the same region and workspace. Set a shared, randomly generated `RIVIXA_MEDIA_TOKEN` on both services. Set `RIVIXA_MEDIA_URL=http://INTERNAL-HOST:10000` on the ERP using the media service's internal host and port. For a public demo on two free web services use the media service's HTTPS URL instead. Free services may need to wake up before an upload succeeds. Leave both media variables unset to run the ERP without uploads.

## Application boundaries

- The browser uses the same-origin Next.js `/api` proxy. The ERP authenticates the employee and checks session, CSRF, role and team membership. The client never receives the media credential.
- For a new visual aid, the ERP sends the uploaded bytes to the private `POST /internal/v1/previews` endpoint. The media service accepts PNG and JPEG up to 1 MB and 12 megapixels. It limits concurrent decoding and returns image details plus a JPEG thumbnail. It has no database access.
- A successful upload stores the original and preview together in one ERP record. The ERP serves stored slides directly. Older slides without thumbnails fall back to their original. If processing is unavailable, uploads return HTTP 503 and leave no partial record. Existing slides, reports, approvals and logins continue to work.
- Outside Docker, set `SPRING_PROFILES_ACTIVE=prod` for real data. The bootstrap never promotes an existing employee. Existing installations without an administrator need a deliberate administrator assignment by the database owner.

## Where to change things

- `backend/src/main/java/com/rivixa/erp/identity` handles login, team assignment and account access. Changing access or passwords invalidates older sessions on their next API request.
- `directory`, `reporting`, `followup` and `planning` own customers, DCRs, follow-ups and tours. `requests` owns leave and expenses. Managers review direct reports. A stale version returns HTTP 409 and a stale batch rolls back together.
- `insights` reads a monthly snapshot for the signed-in employee and up to two reporting levels. `frontend/src/features/insights/summary.ts` calculates metrics and report rows. Exported CSV includes the currently filtered rows. Field averages count drafts. Planned visits match once per customer and date. The pending queue excludes approved leave, holidays and unscheduled Sundays. Dates follow Asia/Kolkata.
- `team` serves bulletins, visual aids and support tickets. `media-service` contains only the stateless processor. In the web app, `frontend/src/features/field/workspace.tsx` connects all feature screens. **Sync** refreshes saved server data and requires a connection.

## Verify

From the root, build both Java services, run the disposable media outage check, then verify the web app.

```powershell
.\backend\mvnw.cmd -f backend/pom.xml -B verify
.\backend\mvnw.cmd -f media-service/pom.xml -B verify
node scripts/verify-media.mjs
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```

Local Java tests use H2 in PostgreSQL compatibility mode. The GitHub workflow uses a disposable PostgreSQL 17 service for ERP tests. Only point `RIVIXA_TEST_DB_*` at a test database. The outage check starts its own demo processes on ephemeral ports, uploads a test image, stops its media process and checks the ERP again.
