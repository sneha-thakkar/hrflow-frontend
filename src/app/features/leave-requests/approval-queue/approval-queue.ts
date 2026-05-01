import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Auth } from '../../../core/services/auth';
import { LeaveRequestService } from '../leave-request';

@Component({
  selector: 'app-approval-queue',
  imports: [DatePipe],
  templateUrl: './approval-queue.html',
  styleUrl: './approval-queue.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalQueue {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly leaveRequestService = inject(LeaveRequestService);

  private readonly leaveRequests = toSignal(this.leaveRequestService.leaveRequests$);

  readonly feedback = signal('');
  readonly actionError = signal('');
  readonly actionInProgress = signal<string | null>(null);
  readonly selectedEmployeeId = signal('all');
  readonly selectedDepartmentId = signal('all');
  readonly isLoading = computed(() => this.leaveRequests() === undefined);

  readonly canAccessQueue = computed(() => this.auth.isHrAdmin() || this.auth.isManager());
  readonly isHrView = computed(() => this.auth.isHrAdmin());

  readonly hrEmployeeOptions = computed(() => {
    if (!this.isHrView()) {
      return [];
    }

    const pendingEmployeeIds = new Set(this.pendingRequests().map((request) => request.employeeId));
    return this.leaveRequestService
      .getActiveEmployees()
      .filter((employee) => pendingEmployeeIds.has(employee.id))
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  });

  readonly hrDepartmentOptions = computed(() => {
    if (!this.isHrView()) {
      return [];
    }

    const pendingDepartmentIds = new Set(
      this.pendingRequests()
        .map((request) => this.leaveRequestService.getEmployeeById(request.employeeId)?.departmentId)
        .filter((departmentId): departmentId is string => !!departmentId),
    );

    return this.leaveRequestService
      .getActiveDepartments()
      .filter((department) => pendingDepartmentIds.has(department.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  readonly pendingRequests = computed(() => {
    const leaveRequests = this.leaveRequests();
    if (!leaveRequests) {
      return [];
    }

    const currentUser = this.auth.user();
    if (!currentUser) {
      return [];
    }

    return leaveRequests
      .filter((request) => request.status === 'pending')
      .filter((request) => {
        if (currentUser.role === 'hr_admin') {
          return true;
        }

        if (currentUser.role !== 'manager') {
          return false;
        }

        const employee = this.leaveRequestService.getEmployeeById(request.employeeId);
        return employee?.managerId === currentUser.employeeId;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  });

  readonly visiblePendingRequests = computed(() => {
    const requests = this.pendingRequests();
    if (!this.isHrView()) {
      return requests;
    }

    const selectedEmployeeId = this.selectedEmployeeId();
    const selectedDepartmentId = this.selectedDepartmentId();

    return requests.filter((request) => {
      const matchesEmployee = selectedEmployeeId === 'all' || request.employeeId === selectedEmployeeId;
      const requestDepartmentId =
        this.leaveRequestService.getEmployeeById(request.employeeId)?.departmentId ?? '';
      const matchesDepartment =
        selectedDepartmentId === 'all' || requestDepartmentId === selectedDepartmentId;
      return matchesEmployee && matchesDepartment;
    });
  });

  readonly remarksByRequest = signal<Record<string, string>>({});

  setRemarks(requestId: string, value: string): void {
    this.remarksByRequest.update((current) => ({
      ...current,
      [requestId]: value,
    }));
  }

  approve(requestId: string): void {
    this.takeAction(requestId, 'approved');
  }

  reject(requestId: string): void {
    this.takeAction(requestId, 'rejected');
  }

  setEmployeeFilter(employeeId: string): void {
    this.selectedEmployeeId.set(employeeId);
  }

  setDepartmentFilter(departmentId: string): void {
    this.selectedDepartmentId.set(departmentId);
  }

  getLeaveTypeName(leaveTypeId: string): string {
    return this.leaveRequestService.getLeaveTypeName(leaveTypeId);
  }

  getEmployeeName(employeeId: string): string {
    return this.leaveRequestService.getEmployeeName(employeeId);
  }

  getEmployeeDepartment(employeeId: string): string {
    const departmentId = this.leaveRequestService.getEmployeeById(employeeId)?.departmentId;
    if (!departmentId) {
      return 'Unknown';
    }

    return this.leaveRequestService.getDepartmentName(departmentId);
  }

  async viewDetails(requestId: string): Promise<void> {
    await this.router.navigate(['/leave-requests', requestId]);
  }

  private takeAction(requestId: string, action: 'approved' | 'rejected'): void {
    this.feedback.set('');
    this.actionError.set('');

    const currentUser = this.auth.user();
    if (!currentUser) {
      this.actionError.set('No logged-in user found.');
      return;
    }

    const shouldProceed = window.confirm(
      action === 'approved'
        ? 'Confirm approval for this leave request?'
        : 'Confirm rejection for this leave request?',
    );
    if (!shouldProceed) {
      return;
    }

    this.actionInProgress.set(requestId);
    const comments = this.remarksByRequest()[requestId] ?? '';
    const result =
      action === 'approved'
        ? this.leaveRequestService.approveLeaveRequest(
            requestId,
            currentUser.employeeId,
            currentUser.role,
            comments,
          )
        : this.leaveRequestService.rejectLeaveRequest(
            requestId,
            currentUser.employeeId,
            currentUser.role,
            comments,
          );

    if (!result.success) {
      this.actionError.set(result.error ?? 'Unable to update leave request.');
      this.actionInProgress.set(null);
      return;
    }

    this.remarksByRequest.update((current) => {
      const next = { ...current };
      delete next[requestId];
      return next;
    });
    this.feedback.set(`Request ${action}.`);
    this.actionInProgress.set(null);
  }

}
