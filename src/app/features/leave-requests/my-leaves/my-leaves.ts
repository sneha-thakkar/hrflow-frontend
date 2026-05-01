import { DatePipe, TitleCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/services/auth';
import { LeaveRequestStatus } from '../../../shared/interfaces/leave-request.interface';
import { LeaveRequestListItem, LeaveRequestService } from '../leave-request';

type StatusFilter = 'all' | LeaveRequestStatus;

@Component({
  selector: 'app-my-leaves',
  imports: [RouterLink, DatePipe, TitleCasePipe],
  templateUrl: './my-leaves.html',
  styleUrl: './my-leaves.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyLeaves {
  private readonly auth = inject(Auth);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly leaveRequestService = inject(LeaveRequestService);

  private readonly leaveRequests = toSignal(this.leaveRequestService.leaveRequests$);

  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  readonly feedback = signal('');
  readonly actionError = signal('');
  readonly actionInProgressId = signal<string | null>(null);
  readonly isLoading = computed(() => this.leaveRequests() === undefined);

  readonly statusOptions: ReadonlyArray<{ label: string; value: StatusFilter }> = [
    { label: 'All statuses', value: 'all' },
    { label: 'Pending', value: 'pending' },
    { label: 'Approved', value: 'approved' },
    { label: 'Rejected', value: 'rejected' },
    { label: 'Cancelled', value: 'cancelled' },
  ];

  readonly allRequests = computed(() => {
    const allRequests = this.leaveRequests();
    if (!allRequests) {
      return [];
    }

    const user = this.auth.user();
    if (!user) {
      return [];
    }

    return allRequests
      .filter((request) => request.employeeId === user.employeeId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((request) => ({
        request,
        latestAction: this.leaveRequestService.getApprovalsByRequest(request.id)[0],
      }));
  });

  readonly yearOptions = computed(() => {
    const years = new Set(
      this.allRequests().map((entry) => Number(entry.request.fromDate.slice(0, 4))),
    );

    return [...years].sort((a, b) => b - a);
  });

  readonly leaveTypeOptions = computed(() => {
    const leaveTypeMap = new Map<string, string>();
    this.allRequests().forEach((entry) => {
      leaveTypeMap.set(entry.request.leaveTypeId, this.getLeaveTypeName(entry.request.leaveTypeId));
    });

    return [...leaveTypeMap.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  readonly selectedYear = computed(() => {
    const year = this.queryParams().get('year');
    if (!year) {
      return 'all';
    }

    const parsed = Number(year);
    if (!Number.isInteger(parsed) || !this.yearOptions().includes(parsed)) {
      return 'all';
    }

    return String(parsed);
  });

  readonly selectedStatus = computed<StatusFilter>(() => {
    const status = this.queryParams().get('status') as StatusFilter | null;
    if (!status || !this.statusOptions.some((option) => option.value === status)) {
      return 'all';
    }

    return status;
  });

  readonly selectedLeaveType = computed(() => {
    const leaveType = this.queryParams().get('leaveType');
    if (!leaveType) {
      return 'all';
    }

    const exists = this.leaveTypeOptions().some((option) => option.id === leaveType);
    return exists ? leaveType : 'all';
  });

  readonly requests = computed(() => {
    const selectedYear = this.selectedYear();
    const selectedStatus = this.selectedStatus();
    const selectedLeaveType = this.selectedLeaveType();

    return this.allRequests().filter((entry) => {
      const requestYear = Number(entry.request.fromDate.slice(0, 4));
      const matchesYear = selectedYear === 'all' || requestYear === Number(selectedYear);
      const matchesStatus =
        selectedStatus === 'all' || entry.request.status === selectedStatus;
      const matchesLeaveType =
        selectedLeaveType === 'all' || entry.request.leaveTypeId === selectedLeaveType;

      return matchesYear && matchesStatus && matchesLeaveType;
    });
  });

  updateYearFilter(year: string): void {
    this.updateFilters({ year });
  }

  updateStatusFilter(status: string): void {
    this.updateFilters({ status });
  }

  updateLeaveTypeFilter(leaveType: string): void {
    this.updateFilters({ leaveType });
  }

  clearFilters(): void {
    this.updateFilters({ year: 'all', status: 'all', leaveType: 'all' });
  }

  cancelRequest(item: LeaveRequestListItem): void {
    this.feedback.set('');
    this.actionError.set('');

    const user = this.auth.user();
    if (!user) {
      this.actionError.set('No logged-in user found.');
      return;
    }

    const shouldContinue = window.confirm(
      item.request.status === 'approved'
        ? 'This leave is already approved. Do you want to cancel it?'
        : 'Do you want to cancel this pending leave request?',
    );
    if (!shouldContinue) {
      return;
    }

    this.actionInProgressId.set(item.request.id);
    const result = this.leaveRequestService.cancelLeaveRequest(
      item.request.id,
      user.employeeId,
      user.role,
    );
    if (!result.success) {
      this.actionError.set(result.error ?? 'Unable to cancel leave request.');
      this.actionInProgressId.set(null);
      return;
    }

    this.feedback.set(
      item.request.status === 'approved'
        ? 'Approved leave cancelled and balance adjusted.'
        : 'Pending leave request cancelled.',
    );
    this.actionInProgressId.set(null);
  }

  getLeaveTypeName(leaveTypeId: string): string {
    return this.leaveRequestService.getLeaveTypeName(leaveTypeId);
  }

  canCancel(item: LeaveRequestListItem): boolean {
    const user = this.auth.user();
    if (!user) {
      return false;
    }

    return this.leaveRequestService.canCancelRequest(item.request, user.employeeId, user.role);
  }

  happenedText(item: LeaveRequestListItem): string {
    const action = item.latestAction;
    const request = item.request;

    if (!action) {
      if (request.status === 'pending') {
        return 'Awaiting manager or HR decision.';
      }

      if (request.status === 'cancelled') {
        return 'Cancelled by you.';
      }

      return 'No action history available yet.';
    }

    const actor = this.leaveRequestService.getEmployeeName(action.approverEmployeeId);
    const verb = action.action === 'approved'
      ? 'Approved'
      : action.action === 'rejected'
        ? 'Rejected'
        : 'Cancelled';
    const commentSuffix = action.comments ? ` Comment: ${action.comments}` : '';

    return `${verb} by ${actor}.${commentSuffix}`;
  }

  private updateFilters(partial: { year?: string; status?: string; leaveType?: string }): void {
    const next = {
      year: partial.year ?? this.selectedYear(),
      status: partial.status ?? this.selectedStatus(),
      leaveType: partial.leaveType ?? this.selectedLeaveType(),
    };

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        year: next.year === 'all' ? null : next.year,
        status: next.status === 'all' ? null : next.status,
        leaveType: next.leaveType === 'all' ? null : next.leaveType,
      },
      queryParamsHandling: 'merge',
    });
  }
}
