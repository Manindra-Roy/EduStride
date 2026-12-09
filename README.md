# EduStride — Institutional ERP, LMS & IoT Biometric Gate Suite

A full-stack Institutional ERP, Learning Management System (LMS), real-time communications, Android mobile app, and ESP32 biometric gate platform for managing student lifecycles, tuition ledgers, curriculum delivery, coaching batches, WebRTC voice lounges, and automated hardware attendance.

---

## Architecture Overview

```text
EduStride/
├── backend/                     # Node.js (ESM) + Express 4 + MongoDB/Mongoose + Socket.IO
│   ├── config/                  # db.js, cloudinary.js, socket.js (JWT auth, Chat, WebRTC signaling)
│   ├── middleware/              # auth.js (JWT + tokenVersion + Active status RBAC), error.js
│   ├── models/                  # 14 Mongoose schemas:
│   │                            #   User, Student, ClassLevel, Subject, Attendance, FeeLedger,
│   │                            #   StudyMaterial, SpecialBatch, ChatMessage, Timetable,
│   │                            #   SystemSetting, BiometricDevice, FingerprintTemplate, GateEntryLog
│   ├── routes/                  # 11 REST routers:
│   │                            #   auth, students, classes, subjects, studyMaterials, fees,
│   │                            #   timetable, automations, specialBatches, biometric, system
│   ├── services/                # attendanceSync, biometricRealtimeSync (Atlas Change Streams),
│   │                            #   cloudStorage, cron (IST alerts), gateNotifier, mailService
│   ├── utils/                   # html.js (XSS escaping), fileValidation.js (magic-byte checks)
│   └── server.js                # Entrypoint, rate limiters, security headers, chat upload/history
├── frontend/                    # React 18 + Vite 5 + Tailwind CSS 3 + Recharts + Socket.IO Client
│   ├── src/
│   │   ├── components/          # Sidebar, ClassTimetable, Preloader, Logo, Footer, PageTitleUpdater
│   │   ├── config/              # socket.js, theme.js (6 dynamic accent themes), appVersion.js
│   │   ├── context/             # AuthContext, CallContext (WebRTC mesh audio + notifications)
│   │   ├── pages/               # Route-split pages: Dashboard, ClassGrid, FeeLedgerPanel,
│   │   │                        #   LmsDownload, ClassChat, BiometricGatePanel, SpecialBatchesPanel,
│   │   │                        #   TimetablePage, AutomationsPanel, Login, Register
│   │   └── utils/               # istDate.js, url.js (cross-origin asset & protocol sanitization)
│   └── vercel.json              # Vercel SPA rewrites & APK MIME headers
├── android/                     # Kotlin Android Hybrid App (WebView + Native Sync Service)
│   └── app/src/main/java/com/edustride/app/
│       ├── MainActivity.kt      # Origin-locked WebView, WebRTC audio, JS bridge, MediaStore downloads
│       ├── BackgroundSocketService.kt # Foreground Socket.IO listener for alerts & incoming calls
│       └── SecureTokenStore.kt  # AndroidKeyStore AES-256-GCM encrypted JWT storage
└── firmware/                    # ESP32-CP2102 + R307S + SSD1306 OLED + Motorized Tray Actuator
    └── edustride_esp32_gate/
        ├── edustride_esp32_gate.ino # Dual-core FreeRTOS, 6-wire touch wake, LittleFS offline queue, OTA
        ├── config.example.h     # Hardware pinout, TLS, OTA, and server failover template
        ├── WIRING_AND_SETUP.md  # Full wiring, power rail, and servo calibration guide
        └── flash.ps1            # USB / Wi-Fi OTA flashing helper
```

---

## Key Platform Capabilities

- **Role-Based Access Control (`SuperAdmin`, `Teacher`, `Student`)**: Single-`SuperAdmin` database constraint, `tokenVersion` immediate session revocation (`POST /api/auth/logout` & password resets), and inactive/graduated student blocking across REST and Socket.IO.
- **Student Lifecycle & Merit Ranking (`/api/students`)**: Auto-recalculated merit roll numbers (`80% exam + 20% attendance`), timetable-integrated multi-session attendance sheets, school & tuition exam ledgers, and idempotent session promotion/archiving.
- **Tuition Ledger & Payment Webhooks (`/api/fees`)**: Rolling 12-month fee matrix (`Paid` / `Unpaid` / `Partial/Pending` / `Free Tier`), HMAC-SHA256 webhook verification with timestamp replay window, and atomic per-transaction receipt deduplication.
- **LMS Handouts & Special Batches (`/api/study-materials`, `/api/special-batches`)**: Magic-byte validated file uploads (Cloudinary + local fallback), curriculum delivery stages, dedicated coaching cohorts with merit leaderboards, schedules, and isolated batch chat rooms.
- **Real-Time Class/Batch Chat & WebRTC Audio (`/api/chats`, Socket.IO)**: Multi-room messaging with multipart attachment/voice-note uploads, reactions, replies, stealth staff presence, and WebRTC mesh voice calling (configurable STUN/TURN via `VITE_TURN_*`).
- **IoT Biometric Gate & Motorized Tray (`/api/biometric`)**: Remote multi-finger R307S enrollment wizard, 1000-slot sensor drift sync, ENTRY/EXIT pairing with auto-attendance and parent email/WhatsApp/SMS alerts, LittleFS-persisted offline scan replay, and dual-server cloud/local failover with MongoDB Change Streams.
- **Automated IST Cron Jobs (`services/cron.js`)**: Monthly tuition reminders (5th at 08:00 IST) and weekly `<75%` attendance alerts (Sunday at 09:00 IST).

---

## Local Development

### Prerequisites
- Node.js `v18+` and `npm`
- MongoDB (local `mongodb://localhost:27017` or MongoDB Atlas replica set)

### Setup & Run
1. Copy `backend/.env.example` to `backend/.env` and set `MONGO_URI` and a strong `JWT_SECRET` (16+ characters).
2. Install dependencies across root, backend, and frontend:
   ```bash
   npm run install-all
   ```
3. Start backend (`:5000`) and frontend (`:3000`) concurrently:
   ```bash
   npm run dev
   ```

For production deployment (Render + Vercel + custom domain), see [DEPLOYMENT.md](DEPLOYMENT.md).
For ESP32 hardware wiring and flashing, see [firmware/edustride_esp32_gate/WIRING_AND_SETUP.md](firmware/edustride_esp32_gate/WIRING_AND_SETUP.md).
