# HRFlow Frontend — Copilot Instructions

## Project Overview

HRFlow is an Angular 21 leave management portal for companies. The active feature under development is **leave submission and manager approval workflow**.

- **Angular:** 21.1.x (standalone components only — no NgModules)
- **Node:** 20.19
- **UI:** Angular Material 21.2.x
- **Testing:** Vitest + jsdom (not Jest/Karma)
- **Date utils:** date-fns

---

## Build & Test Commands

```bash
npm start          # Dev server → http://localhost:4200
npm run build      # Production build
npm test           # Run unit tests (Vitest)
npm run setup:env  # Initialize environment variables
```

> No dedicated lint script. Prettier is configured — format on save is expected.

---

## Architecture

### Standalone Components (mandatory)
All components are standalone. **Never use NgModules.** Use `imports: []` array directly in `@Component`.

### Lazy Loading (mandatory)
Every feature route uses `loadComponent()` or `loadChildren()`. Do not eagerly load feature components.

### Dependency Injection
Use `inject()` function — **not constructor injection** — for all services in components and guards.

```typescript
// ✅ Correct
export class MyComponent {
  private readonly authService = inject(AuthService);
}

// ❌ Avoid
constructor(private authService: AuthService) {}
```

### Signals & Computed (preferred over Observables in components)
Use Angular signals (`signal`, `computed`, `effect`) for component-local state. Reserve RxJS for async data streams from the store.

```typescript
readonly isLoading = signal(false);
readonly filteredLeaves = computed(() =>
  this.leaves().filter(l => l.status === this.selectedStatus())
);
```

### State Management — In-Memory Store
There is no NgRx or external state library. State lives in `InMemoryData` (`src/app/store/in-memory-data.ts`), a root-provided service with BehaviorSubjects and CRUD methods.

Feature-level services (e.g., `LeaveRequestService` at `src/app/features/leave-requests/leave-request.ts`) inject `InMemoryData` and expose domain logic. **Never inject `InMemoryData` directly from a component** — always go through the feature service.

### Reactive Forms (preferred)
Use `ReactiveFormsModule` with typed `FormGroup`/`FormControl`. Avoid template-driven forms.

---

## Feature: Leave Requests (`src/app/features/leave-requests/`)

### Routes
| Path | Component | Access |
|------|-----------|--------|
| `leave-requests/apply` | `ApplyLeaveComponent` | All authenticated |
| `leave-requests/my-leaves` | `MyLeavesComponent` | All authenticated |
| `leave-requests/approval-queue` | `ApprovalQueueComponent` | `manager`, `hr_admin` |
| `leave-requests/:id` | `LeaveDetailComponent` | All authenticated |

### Key Interfaces
- **`LeaveRequest`** — `src/app/shared/interfaces/leave-request.interface.ts`
  Fields: `id, employeeId, leaveTypeId, fromDate, toDate, workingDays, reason, status, createdAt, updatedAt`
- **`LeaveApproval`** — `src/app/shared/interfaces/leave-approval.interface.ts`
  Fields: `id, leaveRequestId, approverId, approvalDate, remarks`
- **`LeaveBalance`** — `src/app/shared/interfaces/leave-balance.interface.ts`

### Status Enum
```typescript
// src/app/shared/enums/leave-status.enum.ts
export enum LeaveStatus { PENDING, APPROVED, REJECTED, CANCELLED }
```

Status transitions: `pending → approved | rejected`, `pending → cancelled` (by employee only).

### Approval Flow
1. Employee submits via `ApplyLeaveComponent` → creates a `LeaveRequest` with `status: 'pending'`
2. Manager/HR sees the request in `ApprovalQueueComponent` → approves or rejects with optional remarks → creates a `LeaveApproval` record and updates `LeaveRequest.status`
3. On approval, decrement `LeaveBalance.used` accordingly (via `LeaveBalanceService`)

### Working Days Calculation
- Use `date-fns` to calculate working days between `fromDate` and `toDate`
- Exclude weekends (Saturday/Sunday) and entries in `publicHolidays` from `InMemoryData`

---

## Auth & Roles

```typescript
// src/app/core/services/auth.ts
readonly user = signal<AuthUser | null>(null);   // read-only
readonly isLoggedIn = computed(...)
readonly userRole = computed(...)
readonly isHrAdmin = computed(...)
readonly isManager = computed(...)
```

Roles: `'hr_admin' | 'manager' | 'employee'`

Guards:
- `authGuard` — protects all non-auth routes; redirects to `/auth/login`
- `roleGuard` — checks `route.data['roles']`; redirects to `/unauthorized`

Use `inject(AuthService).user()` in components to get the current user — never read localStorage directly.

---

## Code Conventions

### File Naming
Follow Angular CLI conventions: `feature-name.component.ts` → `feature-name.ts` (this project omits `.component`).

### Imports Order
1. Angular core (`@angular/core`, `@angular/router`, etc.)
2. Angular Material (`@angular/material/...`)
3. RxJS
4. App-internal (absolute or relative)

### No Barrel Exports
This project does not use `index.ts` barrel files. Import directly from the source file.

### Interfaces Over Classes
Use `interface` for all data models. Reserve `class` for services and components.

### Template Patterns
- Use `@if` / `@for` / `@switch` (Angular 17+ control flow) — **not** `*ngIf` / `*ngFor`
- Use `async` pipe for Observables in templates; prefer signal reads `()` for signal state

---

## Seed Data (Development Reference)

| User | Email | Role |
|------|-------|------|
| Alice | `admin@hrflow.com` | `hr_admin` |
| Bob | `manager@hrflow.com` | `manager` |
| Charlie | `employee@hrflow.com` | `employee` |

Password for all dev accounts: `password123` (check `src/app/store/seed.ts` for details).

---

## Common Pitfalls

- **Do not import `CommonModule`** — it's not needed with standalone components; import specific pipes/directives instead.
- **`uuid` for IDs** — use `import { v4 as uuidv4 } from 'uuid'` when generating new entity IDs.
- **Date storage** — store dates as ISO strings (`string`), not `Date` objects, in interfaces and the in-memory store.
- **`workingDays` must be computed** — never trust user input for this field; always recalculate server-side (or in the service layer here) using date-fns and the public holidays list.
- **Approval queue visibility** — filter by `managerId === currentUser.employeeId` for managers; show all for `hr_admin`.
