# Etamax 2026 - College Fest Platform

An archived record of the **Etamax 2026** cultural, technical, and sports festival platform. It includes student registrations, team management, Razorpay payment integration, ticket allocation, and an admin dashboard.

## Status

This repository is an archived record of the Etamax 2026 fest platform. Production used a different, better implementation. It is not maintained, has known security gaps, and is not meant to be deployed as is. Any sample or setup use should be local only.

---

## Technical Highlights & Badges

[![Next.js 15](https://img.shields.io/badge/Framework-Next.js%2015%20(App%20Router)-blueviolet?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Tailwind CSS](https://img.shields.io/badge/Styling-Tailwind%20CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![MongoDB Atlas](https://img.shields.io/badge/Database-MongoDB%20Atlas-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Razorpay](https://img.shields.io/badge/Payments-Razorpay-02042B?style=for-the-badge&logo=razorpay&logoColor=white)](https://razorpay.com/)
[![Upstash Redis](https://img.shields.io/badge/Rate%20Limiting-Upstash%20Redis-FF4A00?style=for-the-badge&logo=redis&logoColor=white)](https://upstash.com/)
![Theme](https://img.shields.io/badge/Theme-Cosmic%20%2F%20Galaxy-7928CA?style=for-the-badge&logo=nebula)

---

## Screenshots & System Showcase

### Real-time Student Analytics View
Tracks participation checks, event registrations by category, and student departments in a glassmorphic layout.
![Student Analytics](./public/assets/showcase/1.jpeg)

### Events Dashboard & Management
A control panel for event admins to edit slot timetables, create new events, access the offline registry desk, and export reports.
![Event Management Dashboard](./public/assets/showcase/2.jpeg)

### System Demonstration Video
Watch the checkout flow, team creation, slot selection, and webhook payment confirmation in action:
[System Demo Video](./public/assets/showcase/TEST.mp4)

---

## My role

Allen Nadar (GitHub: [nadarallen](https://github.com/nadarallen)): worked across the app with the team. From the commit history: Razorpay payment and webhook fixes, team registration and participation-criteria fixes, slot-wise WhatsApp links and offline email support, admin and student dashboard work, Docker and Nginx setup, MongoDB connection tuning, and later password-handling and session clean-up plus documentation.

## Contributors

Areas below come from the git history and overlap:
*   **Abhishek Kulbainur** ([original repository](https://github.com/abhishekkulbainur/Etamax2026)): event pages, admin work
*   **Alison Pinto**: team payments, registration, PDF reports
*   **JawaanCode27**: teams feature, event management, receipts, WhatsApp links and mail
*   **Allen Nadar**

---

## Key Features

### For Students
*   **Cosmic UI/UX**: Space-themed backgrounds, animated particles (`Galaxy.jsx`), and page transitions powered by `Framer Motion`.
*   **Dynamic Registration**: Real-time event search and filtering by Category (Technical, Cultural, Sports) and Type (Solo, Duo, Group).
*   **Team Workspace**: Create and manage custom teams for group events through a dedicated "My Teams" control panel.
*   **Payment Pipeline**: **Razorpay** integration with webhook verification to confirm slots.
*   **Master Receipts**: PDF receipt generation containing event-specific entry slots and criteria validation.
*   **Participation Checkers**: Visual progress trackers showing whether a student meets requirements (e.g., minimum solo/group registrations).

### For Administrators
*   **Real-time Analytics**: Interactive charts showing total registrants, revenue breakdown, and check-in metrics.
*   **Flexible Event Management**: Create, modify, and delete events with dynamic pricing, slot sizes, and schedules.
*   **Rapid Offline Desk**: A "Rapid Payment" interface designed to record on-the-spot cash payments at physical registration desks.
*   **Bulk Data Exports**: Download formatted PDF registers and Excel/CSV sheets for every event.
*   **Failover Email Notification**: An SMTP pipeline with automatic failover (switching between Hostinger and Google App passwords) to send registration receipts.

---

## Database Schema Architecture

The data storage layer uses MongoDB Atlas structured through Mongoose ODM schemas.

```mermaid
classDiagram
    class User {
        +ObjectId _id
        +String name
        +String email
        +String rollNumber
        +String branch
        +String semester
        +String role
    }
    class Event {
        +String id
        +String name
        +String type (solo|duo|group)
        +String category
        +String club
        +Number price
        +Number minTeamSize
        +Number maxTeamSize
        +Boolean isPublished
        +String[] allowedBranches
    }
    class Slot {
        +ObjectId eventId
        +Number dayNumber
        +String startTime
        +String endTime
        +String venue
        +Number maxCapacity
        +Number registeredCount
        +Number teamsCount
        +String whatsappLink
    }
    class Registration {
        +ObjectId userId
        +ObjectId eventId
        +ObjectId slotId
        +ObjectId paymentId
        +ObjectId teamId
        +String fullName
        +String rollNumber
        +String email
        +String branch
        +String semester
        +String status (PENDING|CONFIRMED|CANCELLED|ATTENDED)
        +String etamaxId
        +String qrCodeHash
        +ObjectId confirmedBy
        +Date confirmedAt
        +Boolean emailSent
    }
    class Team {
        +String name
        +String code
        +ObjectId eventId
        +ObjectId leaderId
        +Object[] members
        +String status (OPEN|CONFIRMED|CANCELLED)
        +ObjectId slotId
        +Date expiresAt
    }
    class Payment {
        +ObjectId userId
        +String gatewayOrderId
        +String gatewayPaymentId
        +Number amount
        +String status (PENDING|SUCCESS|FAILED)
        +Object metadata
    }

    Registration --> User : references userId
    Registration --> Event : references eventId
    Registration --> Slot : references slotId
    Registration --> Team : references teamId
    Registration --> Payment : references paymentId
    Slot --> Event : references eventId
    Team --> Event : references eventId
    Team --> User : references leaderId
    Payment --> User : references userId
```

### Key Schema Optimizations
*   **Compound Indexes**: A unique index on `{ userId: 1, eventId: 1 }` prevents duplicate student registrations for the same event at the database layer.
*   **Auditing Snapshot**: The `Registration` document stores a snapshot of `fullName`, `rollNumber`, `branch`, and `semester` at the time of ticket checkout, ensuring records remain accurate even if students modify their profiles later.
*   **Sparse Indexes**: `etamaxId` uses a sparse index to allow null values for pending checkouts while ensuring uniqueness once confirmed.

---

## Core Architecture & Pipeline Workflows

The platform uses Next.js App Router API endpoints combined with Razorpay webhook routing for transactional consistency and failovers.

### 1. Payment Lifecycle & Verification Flow
```mermaid
sequenceDiagram
    autonumber
    actor Student as Student (Browser)
    participant NextJS as Next.js Server Actions
    participant Mongo as MongoDB Atlas
    participant Razorpay as Razorpay API
    participant Webhook as Webhook Handler (/api/webhooks/razorpay)
    participant SMTP as SMTP Failover Engine

    Student->>NextJS: Choose Events & Click "Pay"
    NextJS->>Mongo: Create Payment Record (PENDING) & Reserve Slot Capacity
    NextJS->>Razorpay: Create Order ID
    Razorpay-->>NextJS: Return Order ID
    NextJS-->>Student: Initialize Razorpay Checkout Modal
    Student->>Razorpay: Complete Payment (UPI/Card)
    Razorpay->>Webhook: HTTP POST Webhook (payment.captured)
    Note over Webhook: Validate Signature (HMAC-SHA256)
    alt Signature is Valid
        Webhook->>Mongo: Update Payment Status to SUCCESS
        Webhook->>Mongo: Confirm Registrations (Generate ETAMAX IDs & QR Hashes)
        Webhook->>SMTP: Trigger Email Dispatch
        loop SMTP Failover Cycle
            SMTP->>SMTP: Select Hostinger / Gmail SMTP Credentials
            SMTP->>Student: Send Confirmation Email with Master Receipt
            Note over SMTP: If success, break — if fail, rotate to next account
        end
        SMTP-->>Mongo: Update registrations with emailSent = true
        Webhook-->>Razorpay: 200 OK Response
    else Signature Invalid
        Webhook-->>Razorpay: 400 Bad Request
    end
```

### 2. SMTP Failover & Rotation Engine
To handle bulk confirmation emails and avoid hitting server-specific limit caps, the server rotates through multiple SMTP accounts automatically:
```mermaid
graph TD
    A[Start Email Dispatch] --> B{Are SMTP accounts configured?}
    B -- No --> C[Log Error: No Email Configured]
    B -- Yes --> D[Index Configured SMTP Accounts]
    D --> E[Select Current Active Account]
    E --> F{Is it a Gmail Account?}
    F -- Yes --> G[Configure Gmail Service Transport]
    F -- No --> H[Configure SMTP Server Transport]
    G --> I[Attempt to Send Email via Nodemailer]
    H --> I
    I --> J{Did send succeed?}
    J -- Yes --> K[Set emailSent = true]
    K --> L[Update MongoDB Registrations status]
    L --> M[End Process - Success]
    J -- No --> N[Log error for current account]
    N --> O{Any remaining accounts in list?}
    O -- Yes --> P[Advance to next account]
    P --> E
    O -- No --> Q[Log: All accounts failed]
    Q --> R[End Process - Failover exhausted]
```

### 3. Database Integrity & Capacity Rollback
When transactions fail or are cancelled, the system automatically self-heals by rolling back reservations and releasing ticket capacities:
```mermaid
flowchart TD
    A[Webhook receives payment.failed] --> B[Find Payment in MongoDB]
    B --> C[Set Payment Status to FAILED]
    C --> D{Is it a Team Event?}
    D -- Yes --> E[Find Team in MongoDB]
    E --> F[Delete all Registrations created by this payment]
    F --> G[Revert Team Status to OPEN]
    G --> H[Mark all Members paymentStatus as PENDING]
    H --> I[Decrement Slot teamsCount by 1]
    I --> L[Send Payment Failed Email to Student]
    D -- No --> J[Delete Solo Registration created by this payment]
    J --> K[Decrement Slot registeredCount by 1]
    K --> L
    L --> M[End Cleanup Process]
```

---

## Business & System Rules

### Student Event Participation Criteria
To earn completion and gain access to event WhatsApp groups, each student profile must satisfy the following dynamic checks evaluated in [src/lib/criteria.ts](src/lib/criteria.ts):
1.  **Day Coverage**: At least one confirmed registration on **Day 1**, **Day 2**, and **Day 3** of the festival.
2.  **Category Coverage**: At least one registration in each of the following categories: **Technical**, **Cultural**, and **Seminar**.
3.  **Team Engagement**: Minimum of one **Team Event** registration (solo-only profiles are flagged as pending).

### Admin Offline Desk Cascades ("Leader Pays All")
The rapid offline cash payment desk utilizes a leader-driven model to process team transactions:
*   An admin searches for a student at the physical registration desk and selects their profile.
*   The system loads all pending event fees. For team events, **only the Team Leader** has an "Approve Cash" button.
*   Once the admin approves the leader's cash registration, the server cascades confirmation to **all other team members**, automatically generating their respective `Registration` models, ETAMAX tickets, and QR verification hashes.

---

## Project Directory Structure

The repository is organized following clean, modular Next.js architecture guidelines:

```
Etamax2026/
├── docs/                      # Documentation and developer guides
│   └── failover-email-guide.md
├── nginx/                     # Reverse proxy and server configurations
├── public/                    # Static assets, branding, and showcases
│   └── assets/showcase/       # Demo video and screenshot assets
├── scripts/                   # Seeding, verification, and testing utilities
│   ├── check_env.js           # Validates current local environment variables
│   ├── seed-events.js         # Seeds the DB with official festival events
│   ├── test-email.js          # Tests nodemailer configurations
│   └── verify-mongo.js        # Tests MongoDB connection credentials
├── src/
│   ├── app/                   # Next.js App Router (Pages & API Endpoints)
│   │   ├── admin/             # Admin dashboard panels & analytics
│   │   ├── api/               # Server-side API endpoints & Razorpay webhooks
│   │   ├── events/            # Space-themed event explorer
│   │   ├── payment/           # Payment gateway checkout interface
│   │   └── profile/           # Student profile & registered events
│   ├── components/            # Reusable UI widgets and layout modules
│   │   ├── admin/             # Specialized panels (OfflineDeskPanel, QuickExport)
│   │   ├── ui/                # Core interactive elements (buttons, inputs)
│   │   ├── Galaxy.jsx         # Canvas-based background animation
│   │   └── TeamManager.jsx    # Component managing team creations
│   ├── data/                  # Event datasets and layout mappings
│   ├── hooks/                 # Custom React state hooks
│   ├── lib/                   # Database instance and auth handler singletons
│   ├── models/                # MongoDB Mongoose collection schemas
│   ├── server-actions/        # Secure server-side database mutation operations
│   └── utils/                 # General utility scripts and formats
├── .env.example               # Standard environment variable template
├── Dockerfile                 # Multi-stage production container setup
└── docker-compose.yml         # Local container development configuration
```

---

## Installation & Setup

Set up your local environment:

### 1. Clone the Repository
```bash
git clone https://github.com/nadarallen/Etamax2026.git
cd Etamax2026
```

### 2. Install Core Dependencies
Ensure you have `Node.js 20+` installed:
```bash
npm install
```

### 3. Configure the Environment
Duplicate the environment template file and customize it:
```bash
cp .env.example .env.local
```
Open `.env.local` in your preferred editor and fill in your connection strings and api credentials:
*   `MONGODB_URI`: Connection string for Atlas or local MongoDB instance.
*   `JWT_SECRET`: Random string used to sign user auth tokens.
*   `RAZORPAY_KEY_ID`: API key from your Razorpay Dashboard.
*   `UPSTASH_REDIS_REST_URL`: Credentials for middleware request rate limiting.

### 4. Run Environment Diagnostics
Verify your credentials and databases are functional:
```bash
# Test MongoDB connection
node scripts/verify-mongo.js

# Check for missing environment variables
node scripts/check_env.js
```

### 5. Seed Initial Data
Populate your database with the default event schedule:
```bash
node scripts/seed-events.js
```
Note: the admin seed scripts need passwords in environment variables: `ADMIN_PASSWORD` (`seed-admin.js`, `seed-admin-mongo.js`), `SUPER_ADMIN_PASSWORD` and `CLUB_ADMIN_PASSWORD` (`create_admins.js`); they exit if these are missing.

### 6. Launch the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the app locally.

---

## Docker (local)

The local Docker configuration is kept for reference:

```bash
# Start Nginx, App, MongoDB, and Redis containers in detached mode
docker-compose up -d
```
The Docker setup compiles the Next.js app in `standalone` output mode.

---

## License

MIT License, see [LICENSE](./LICENSE).
