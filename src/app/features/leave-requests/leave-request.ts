import { inject, Injectable } from '@angular/core';
import { UserRole } from '../../shared/interfaces/user.interface';
import { Department } from '../../shared/interfaces/department.interface';
import { InMemoryData } from '../../store/in-memory-data';
import { LeaveApproval } from '../../shared/interfaces/leave-approval.interface';
import { LeaveBalance } from '../../shared/interfaces/leave-balance.interface';
import { Employee } from '../../shared/interfaces/employee.interface';
import { LeaveRequest as LeaveRequestModel } from '../../shared/interfaces/leave-request.interface';
import { LeaveType } from '../../shared/interfaces/leave-type.interface';
import { calculateWorkingDays } from '../../shared/utils/working-days.util';

export interface SubmitLeaveRequestInput {
  employeeId: string;
  leaveTypeId: string;
  fromDate: string;
  toDate: string;
  reason: string;
}

export interface LeaveRequestActionResult {
  success: boolean;
  error?: string;
  request?: LeaveRequestModel;
}

export interface LeaveRequestListItem {
  request: LeaveRequestModel;
  latestAction?: LeaveApproval;
}

@Injectable({
  providedIn: 'root',
})
export class LeaveRequestService {
  private readonly dataService = inject(InMemoryData);

  readonly leaveRequests$ = this.dataService.leaveRequests$;

  getActiveLeaveTypes(): LeaveType[] {
    return this.dataService.leaveTypes.filter((leaveType) => leaveType.isActive);
  }

  getActiveEmployees(): Employee[] {
    return this.dataService.employees.filter((employee) => employee.isActive);
  }

  getActiveDepartments(): Department[] {
    return this.dataService.departments.filter((department) => department.isActive);
  }

  getEmployeeById(employeeId: string): Employee | undefined {
    return this.findEmployeeById(employeeId);
  }

  getBalanceForEmployeeLeaveType(
    employeeId: string,
    leaveTypeId: string,
    year = new Date().getFullYear(),
  ): LeaveBalance | undefined {
    return this.dataService.leaveBalances.find(
      (balance) =>
        balance.employeeId === employeeId &&
        balance.leaveTypeId === leaveTypeId &&
        balance.year === year,
    );
  }

  getLeaveRequestsByEmployee(employeeId: string): LeaveRequestModel[] {
    return this.dataService.leaveRequests
      .filter((request) => request.employeeId === employeeId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  getLeaveRequestListItemsByEmployee(employeeId: string): LeaveRequestListItem[] {
    return this.getLeaveRequestsByEmployee(employeeId).map((request) => ({
      request,
      latestAction: this.getApprovalsByRequest(request.id)[0],
    }));
  }

  getPendingRequestsForApprover(
    approverEmployeeId: string,
    approverRole: UserRole,
  ): LeaveRequestModel[] {
    const pendingRequests = this.dataService.leaveRequests.filter(
      (request) => request.status === 'pending',
    );

    if (approverRole === 'hr_admin') {
      return pendingRequests.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }

    if (approverRole !== 'manager') {
      return [];
    }

    return pendingRequests
      .filter((request) => {
        const employee = this.findEmployeeById(request.employeeId);
        return employee?.managerId === approverEmployeeId;
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  getLeaveRequestById(requestId: string): LeaveRequestModel | undefined {
    return this.dataService.leaveRequests.find((request) => request.id === requestId);
  }

  getApprovalsByRequest(requestId: string): LeaveApproval[] {
    return this.dataService.leaveApprovals
      .filter((approval) => approval.leaveRequestId === requestId)
      .sort((a, b) => b.actionDate.getTime() - a.actionDate.getTime());
  }

  submitLeaveRequest(input: SubmitLeaveRequestInput): LeaveRequestActionResult {
    if (!input.leaveTypeId) {
      return { success: false, error: 'Please select a leave type.' };
    }

    if (!input.reason.trim()) {
      return { success: false, error: 'Please provide a reason for leave.' };
    }

    const employee = this.findEmployeeById(input.employeeId);
    if (!employee || !employee.isActive) {
      return { success: false, error: 'Selected employee was not found.' };
    }

    const leaveType = this.dataService.leaveTypes.find(
      (candidate) => candidate.id === input.leaveTypeId && candidate.isActive,
    );
    if (!leaveType) {
      return { success: false, error: 'Selected leave type is not available.' };
    }

    const workingDays = this.calculateWorkingDays(input.fromDate, input.toDate);
    if (workingDays <= 0) {
      return {
        success: false,
        error: 'Select a valid date range with at least one working day.',
      };
    }

    const currentYear = new Date().getFullYear();
    const balance = this.getBalanceForEmployeeLeaveType(
      input.employeeId,
      input.leaveTypeId,
      currentYear,
    );
    if (!balance) {
      return {
        success: false,
        error: 'No leave balance record found for this employee and leave type.',
      };
    }

    const availableDays = balance.totalAllocated + balance.carryForward - balance.used;
    if (workingDays > availableDays) {
      return {
        success: false,
        error: `Requested ${workingDays} day(s) exceeds available balance of ${availableDays} day(s).`,
      };
    }

    const now = this.dataService.now();
    const request: LeaveRequestModel = {
      id: this.dataService.generateId(),
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      workingDays,
      reason: input.reason.trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    this.dataService.addLeaveRequest(request);
    return { success: true, request };
  }

  approveLeaveRequest(
    requestId: string,
    approverEmployeeId: string,
    approverRole: UserRole,
    comments: string,
  ): LeaveRequestActionResult {
    return this.actionLeaveRequest(requestId, approverEmployeeId, approverRole, 'approved', comments);
  }

  rejectLeaveRequest(
    requestId: string,
    approverEmployeeId: string,
    approverRole: UserRole,
    comments: string,
  ): LeaveRequestActionResult {
    return this.actionLeaveRequest(requestId, approverEmployeeId, approverRole, 'rejected', comments);
  }

  cancelLeaveRequest(
    requestId: string,
    actorEmployeeId: string,
    actorRole: UserRole = 'employee',
    reason = '',
  ): LeaveRequestActionResult {
    const request = this.getLeaveRequestById(requestId);
    if (!request) {
      return { success: false, error: 'Leave request not found.' };
    }

    const canActorCancel = actorRole === 'hr_admin' || request.employeeId === actorEmployeeId;
    if (!canActorCancel) {
      return { success: false, error: 'You are not authorized to cancel this leave request.' };
    }

    if (request.status !== 'pending' && request.status !== 'approved') {
      return {
        success: false,
        error: 'Only pending or approved requests can be cancelled.',
      };
    }

    let balance: LeaveBalance | undefined;
    if (request.status === 'approved') {
      const year = Number(request.fromDate.slice(0, 4));
      balance = this.getBalanceForEmployeeLeaveType(request.employeeId, request.leaveTypeId, year);

      if (!balance) {
        return {
          success: false,
          error: 'Cannot cancel approved leave because no balance record exists for that year.',
        };
      }
    }

    const now = this.dataService.now();
    const updatedRequest: LeaveRequestModel = {
      ...request,
      status: 'cancelled',
      updatedAt: now,
    };
    this.dataService.updateLeaveRequest(updatedRequest);

    this.dataService.addLeaveApproval({
      id: this.dataService.generateId(),
      leaveRequestId: request.id,
      approverEmployeeId: actorEmployeeId,
      action: 'cancelled',
      comments: reason.trim(),
      actionDate: now,
    });

    if (balance) {
      this.dataService.updateLeaveBalance({
        ...balance,
        used: Math.max(0, balance.used - request.workingDays),
      });
    }

    return { success: true, request: updatedRequest };
  }

  canCancelRequest(
    request: LeaveRequestModel,
    actorEmployeeId: string,
    actorRole: UserRole,
  ): boolean {
    if (actorRole !== 'hr_admin' && request.employeeId !== actorEmployeeId) {
      return false;
    }

    return request.status === 'pending' || request.status === 'approved';
  }

  canViewRequest(request: LeaveRequestModel, userEmployeeId: string, userRole: UserRole): boolean {
    if (userRole === 'hr_admin') {
      return true;
    }

    return request.employeeId === userEmployeeId;
  }

  getEmployeeName(employeeId: string): string {
    const employee = this.findEmployeeById(employeeId);
    if (!employee) {
      return 'Unknown employee';
    }

    return `${employee.firstName} ${employee.lastName}`;
  }

  getLeaveTypeName(leaveTypeId: string): string {
    return this.dataService.leaveTypes.find((leaveType) => leaveType.id === leaveTypeId)?.name ?? 'Unknown';
  }

  getDepartmentName(departmentId: string): string {
    return this.dataService.departments.find((department) => department.id === departmentId)?.name ?? 'Unknown';
  }

  calculateWorkingDays(fromDate: string, toDate: string): number {
    return calculateWorkingDays(fromDate, toDate, this.dataService.publicHolidays);
  }

  private actionLeaveRequest(
    requestId: string,
    approverEmployeeId: string,
    approverRole: UserRole,
    action: 'approved' | 'rejected',
    comments: string,
  ): LeaveRequestActionResult {
    if (approverRole !== 'manager' && approverRole !== 'hr_admin') {
      return { success: false, error: 'You are not authorized to take this action.' };
    }

    const request = this.getLeaveRequestById(requestId);
    if (!request) {
      return { success: false, error: 'Leave request not found.' };
    }

    if (request.status !== 'pending') {
      return { success: false, error: 'Only pending requests can be updated.' };
    }

    if (approverRole === 'manager') {
      const employee = this.findEmployeeById(request.employeeId);
      if (employee?.managerId !== approverEmployeeId) {
        return { success: false, error: 'Managers can only act on direct reports.' };
      }
    }

    let balance: LeaveBalance | undefined;
    if (action === 'approved') {
      balance = this.getBalanceForEmployeeLeaveType(
        request.employeeId,
        request.leaveTypeId,
        this.dataService.now().getFullYear(),
      );

      if (!balance) {
        return {
          success: false,
          error: 'No leave balance record found for this request. Please contact HR.',
        };
      }
    }

    const now = this.dataService.now();
    this.dataService.addLeaveApproval({
      id: this.dataService.generateId(),
      leaveRequestId: request.id,
      approverEmployeeId,
      action,
      comments: comments.trim(),
      actionDate: now,
    });

    const updatedRequest: LeaveRequestModel = {
      ...request,
      status: action,
      updatedAt: now,
    };
    this.dataService.updateLeaveRequest(updatedRequest);

    if (action === 'approved' && balance) {
      this.dataService.updateLeaveBalance({
        ...balance,
        used: balance.used + request.workingDays,
      });
    }

    return { success: true, request: updatedRequest };
  }

  private findEmployeeById(employeeId: string): Employee | undefined {
    return this.dataService.employees.find((employee) => employee.id === employeeId);
  }
}
