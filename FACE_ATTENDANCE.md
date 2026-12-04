# Face Attendance

Employees register their face when they create an account. After that, they record attendance by face recognition. Each person gets **3 attempts per day**. After 3 failed scans in a row, face attendance is **locked** for that person until HR or an admin unlocks it, or until the next day.

## How it works

| Step | Where | What happens |
| --- | --- | --- |
| Register | `/signup` | The sign-up form requires a face capture (3 photos). The browser turns each photo into a 128-number face descriptor with face-api.js. The server checks that all samples show the same person and that the face is not already on another account. |
| Existing accounts | `/face-attendance` | Users who don't have a face on file (for example, accounts imported by CSV) are asked to register a face the first time they open this page. |
| Record attendance (signed in) | `/face-attendance` | Scan your face. The server compares it with your registered face and records the time. |
| Record attendance (kiosk) | `/kiosk` (public, also linked from the login page) | Type your employee/biometric ID, then scan your face. This is meant for a shared tablet or PC at the office entrance. |
| Monitor | `/attendance/face` (admin/HR) | Shows who has registered a face and each person's attempts, failures and locks for the day, plus a scan log. Buttons: **Unlock** (gives 3 new attempts) and **Reset face** (makes the person register again). |

### Attempt rules
- Only scans where a face was actually compared count as attempts. A capture with no face, several faces, or a bad connection does not use an attempt.
- A successful scan, or an HR/admin unlock, resets the failure count.
- After 3 consecutive failures, the server refuses further scans with HTTP `423` until someone unlocks it. Every attempt is stored in the `FaceAttendanceAttempts` table.

### Where punches go
A matched face adds the current time to that day's `AttendanceRecords` row. The row is keyed by the employee's biometric ID, the same as uploaded biometric files, so payroll, CSC Form 48, analytics and anomaly checks pick up face punches automatically. The existing AM in / AM out / PM in / PM out slot logic decides which slot the time goes into. Limits: 4 punches per day, and a repeat scan within 60 seconds is ignored.

## Configuration (backend `.env`, all optional)

| Variable | Default | Meaning |
| --- | --- | --- |
| `FACE_MATCH_THRESHOLD` | `0.5` | Maximum face distance that still counts as a match. Lower is stricter. |
| `ATTENDANCE_TIMEZONE` | `Asia/Manila` | Timezone used for the attendance date and time. |

## Setup notes
- **Database:** no manual migration is needed. On startup the server adds the `faceDescriptors` and `faceRegisteredAt` columns to `Users` and creates the `FaceAttendanceAttempts` table.
- **Models:** the face-api.js model files (about 7 MB) are copied from `node_modules/@vladmandic/face-api/model` into `attendance/public/models/face-api`. This happens automatically on `npm install`, `npm run dev` and `npm run build`, and the folder is git-ignored.
- **Camera access:** browsers only allow the camera over **HTTPS or on `localhost`**. If you open the system from another device on the LAN (for example `http://192.168.x.x:5173`), serve it over HTTPS.
- **Privacy:** no face photos are stored. Only the numeric descriptors are saved, and they are never sent back to the browser.

## Limitations
- There is no liveness / anti-spoofing check, so a good photo of a registered person could pass. If this matters, place the kiosk where staff can see it, or add a blink/head-turn check.
- The kiosk endpoints are public and rate-limited per IP. Someone who knows an employee's ID could use up that employee's 3 attempts. HR can unlock them from the Face Verification page.
