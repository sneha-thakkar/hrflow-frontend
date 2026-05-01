import { DatePipe, TitleCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Auth } from '../../../core/services/auth';
import { LeaveRequestService } from '../../leave-requests/leave-request';
import { EmployeeService } from '../employee';

@Component({
  selector: 'app-employee-detail',
  imports: [RouterLink, DatePipe, TitleCasePipe],
  templateUrl: './employee-detail.html',
  styleUrl: './employee-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmployeeDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(Auth);
  private readonly employeeService = inject(EmployeeService);
  private readonly leaveRequestService = inject(LeaveRequestService);

  private readonly requestRefresh = toSignal(this.leaveRequestService.leaveRequests$, {
    initialValue: [],
  });

  readonly employeeId = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  readonly employee = computed(() => {
    const id = this.employeeId().get('id');
    if (!id) {
      return undefined;
    }

    return this.employeeService.findById(id);
  });

  readonly canViewEmployee = computed(() => {
    const user = this.auth.user();
    const employee = this.employee();
    if (!user || !employee) {
      return false;
    }

    if (user.role === 'hr_admin') {
      return true;
    }

    if (user.role === 'manager') {
      return employee.managerId === user.employeeId || employee.id === user.employeeId;
    }

    return employee.id === user.employeeId;
  });

  readonly leaveRequests = computed(() => {
    this.requestRefresh();
    const employee = this.employee();
    if (!employee) {
      return [];
    }

    return this.leaveRequestService.getLeaveRequestsByEmployee(employee.id);
  });

  readonly pendingCount = computed(
    () => this.leaveRequests().filter((request) => request.status === 'pending').length,
  );

  readonly approvedCount = computed(
    () => this.leaveRequests().filter((request) => request.status === 'approved').length,
  );

  readonly rejectedCount = computed(
    () => this.leaveRequests().filter((request) => request.status === 'rejected').length,
  );

  getDepartmentName(departmentId: string): string {
    return this.employeeService.getDepartmentName(departmentId);
  }

  getLeaveTypeName(leaveTypeId: string): string {
    return this.leaveRequestService.getLeaveTypeName(leaveTypeId);
  }

  getEmployeeName(employeeId: string): string {
    return this.leaveRequestService.getEmployeeName(employeeId);
  }

}
