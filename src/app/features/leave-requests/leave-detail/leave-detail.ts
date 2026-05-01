import { DatePipe, TitleCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Auth } from '../../../core/services/auth';
import { LeaveRequestStatus } from '../../../shared/interfaces/leave-request.interface';
import { LeaveRequestService } from '../leave-request';

@Component({
  selector: 'app-leave-detail',
  imports: [RouterLink, DatePipe, TitleCasePipe],
  templateUrl: './leave-detail.html',
  styleUrl: './leave-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeaveDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(Auth);
  private readonly leaveRequestService = inject(LeaveRequestService);

  private readonly leaveRequests = toSignal(this.leaveRequestService.leaveRequests$);

  readonly actionError = signal('');
  readonly feedback = signal('');
  readonly actionInProgress = signal(false);

  readonly requestId = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  readonly isLoading = computed(() => this.leaveRequests() === undefined);

  readonly leaveRequest = computed(() => {
    const allRequests = this.leaveRequests();
    if (!allRequests) {
      return undefined;
    }

    const id = this.requestId().get('id');
    if (!id) {
      return undefined;
    }

    return allRequests.find((request) => request.id === id);
  });

  readonly canView = computed(() => {
    const currentUser = this.auth.user();
    const request = this.leaveRequest();
    if (!currentUser || !request) {
      return false;
    }

    return this.leaveRequestService.canViewRequest(request, currentUser.employeeId, currentUser.role);
  });

  readonly approvals = computed(() => {
    const request = this.leaveRequest();
    if (!request) {
      return [];
    }

    return this.leaveRequestService.getApprovalsByRequest(request.id);
  });

  readonly canCancel = computed(() => {
    const currentUser = this.auth.user();
    const request = this.leaveRequest();
    if (!currentUser || !request) {
      return false;
    }

    return this.leaveRequestService.canCancelRequest(request, currentUser.employeeId, currentUser.role);
  });

  cancelRequest(): void {
    this.actionError.set('');
    this.feedback.set('');

    const currentUser = this.auth.user();
    const request = this.leaveRequest();
    if (!currentUser || !request) {
      this.actionError.set('Unable to identify current request or user.');
      return;
    }

    const shouldProceed = window.confirm(
      request.status === 'approved'
        ? 'This leave is approved. Cancel and roll back the leave balance?'
        : 'Cancel this leave request?',
    );
    if (!shouldProceed) {
      return;
    }

    this.actionInProgress.set(true);
    const result = this.leaveRequestService.cancelLeaveRequest(
      request.id,
      currentUser.employeeId,
      currentUser.role,
    );

    if (!result.success) {
      this.actionError.set(result.error ?? 'Unable to cancel leave request.');
      this.actionInProgress.set(false);
      return;
    }

    this.feedback.set(
      request.status === 'approved'
        ? 'Approved leave has been cancelled and balance adjusted.'
        : 'Leave request cancelled successfully.',
    );
    this.actionInProgress.set(false);
  }

  getEmployeeName(employeeId: string): string {
    return this.leaveRequestService.getEmployeeName(employeeId);
  }

  getLeaveTypeName(leaveTypeId: string): string {
    return this.leaveRequestService.getLeaveTypeName(leaveTypeId);
  }

  getStatusClass(status: LeaveRequestStatus | 'cancelled'): string {
    return `status status-${status}`;
  }

}
