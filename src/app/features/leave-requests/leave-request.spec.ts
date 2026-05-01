import { TestBed } from '@angular/core/testing';
import { Employee } from '../../shared/interfaces/employee.interface';
import { InMemoryData } from '../../store/in-memory-data';
import { Seed } from '../../store/seed';
import { LeaveRequestService } from './leave-request';

describe('LeaveRequestService', () => {
  let service: LeaveRequestService;
  let dataService: InMemoryData;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(LeaveRequestService);
    dataService = TestBed.inject(InMemoryData);
    TestBed.inject(Seed).seed();
  });

  it('blocks submit when leaveTypeId is missing', () => {
    const result = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: '',
      fromDate: '2026-05-04',
      toDate: '2026-05-05',
      reason: 'Family event',
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('leave type');
  });

  it('fails with an explicit error when no balance record exists', () => {
    const employeeWithoutBalance: Employee = {
      id: 'emp-no-balance',
      userId: 'user-no-balance',
      firstName: 'No',
      lastName: 'Balance',
      designation: 'Engineer',
      departmentId: 'dept-1',
      managerId: 'emp-2',
      joiningDate: '2026-01-01',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    dataService.addEmployee(employeeWithoutBalance);

    const result = service.submitLeaveRequest({
      employeeId: employeeWithoutBalance.id,
      leaveTypeId: 'lt-1',
      fromDate: '2026-05-04',
      toDate: '2026-05-06',
      reason: 'Vacation',
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('No leave balance record found');
  });

  it('shows manager only direct-report requests in pending queue', () => {
    const directReportRequest = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-1',
      fromDate: '2026-05-04',
      toDate: '2026-05-05',
      reason: 'Personal task',
    });

    const hrRequest = service.submitLeaveRequest({
      employeeId: 'emp-1',
      leaveTypeId: 'lt-2',
      fromDate: '2026-05-06',
      toDate: '2026-05-06',
      reason: 'Medical appointment',
    });

    expect(directReportRequest.success).toBe(true);
    expect(hrRequest.success).toBe(true);

    const managerQueue = service.getPendingRequestsForApprover('emp-2', 'manager');

    expect(managerQueue.length).toBeGreaterThan(0);
    expect(managerQueue.every((request) => request.employeeId === 'emp-3')).toBe(true);
  });

  it('updates leave balance used days on approval', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-1',
      fromDate: '2026-05-04',
      toDate: '2026-05-06',
      reason: 'Trip',
    });

    expect(submitResult.success).toBe(true);
    const request = submitResult.request;
    expect(request).toBeDefined();

    const initialBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-1');
    expect(initialBalance).toBeDefined();

    const approveResult = service.approveLeaveRequest(
      request!.id,
      'emp-2',
      'manager',
      'Approved for planned leave',
    );

    expect(approveResult.success).toBe(true);

    const updatedBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-1');
    expect(updatedBalance?.used).toBe((initialBalance?.used ?? 0) + (request?.workingDays ?? 0));
  });

  it('cancels a pending request without touching used balance', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-2',
      fromDate: '2026-05-12',
      toDate: '2026-05-13',
      reason: 'Personal work',
    });

    expect(submitResult.success).toBe(true);

    const beforeBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-2');
    const cancelResult = service.cancelLeaveRequest(submitResult.request!.id, 'emp-3');

    expect(cancelResult.success).toBe(true);
    expect(cancelResult.request?.status).toBe('cancelled');

    const afterBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-2');
    expect(afterBalance?.used).toBe(beforeBalance?.used);
  });

  it('cancels an approved request and restores used balance', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-1',
      fromDate: '2026-05-19',
      toDate: '2026-05-20',
      reason: 'Travel',
    });

    expect(submitResult.success).toBe(true);
    const request = submitResult.request!;

    const approveResult = service.approveLeaveRequest(request.id, 'emp-2', 'manager', 'Approved');
    expect(approveResult.success).toBe(true);

    const afterApprovalBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-1');
    expect(afterApprovalBalance).toBeDefined();

    const cancelResult = service.cancelLeaveRequest(request.id, 'emp-3');
    expect(cancelResult.success).toBe(true);
    expect(cancelResult.request?.status).toBe('cancelled');

    const afterCancelBalance = service.getBalanceForEmployeeLeaveType('emp-3', 'lt-1');
    expect(afterCancelBalance?.used).toBe((afterApprovalBalance?.used ?? 0) - request.workingDays);
  });

  it('does not allow cancelling a rejected request', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-3',
      fromDate: '2026-06-01',
      toDate: '2026-06-02',
      reason: 'Work from hometown',
    });

    expect(submitResult.success).toBe(true);
    const request = submitResult.request!;

    const rejectResult = service.rejectLeaveRequest(request.id, 'emp-2', 'manager', 'Not feasible now');
    expect(rejectResult.success).toBe(true);

    const cancelResult = service.cancelLeaveRequest(request.id, 'emp-3');
    expect(cancelResult.success).toBe(false);
    expect(cancelResult.error).toContain('Only pending or approved requests can be cancelled');
  });

  it('allows HR to cancel another employee approved leave', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-1',
      fromDate: '2026-06-10',
      toDate: '2026-06-11',
      reason: 'Family trip',
    });

    expect(submitResult.success).toBe(true);
    const request = submitResult.request!;

    const approveResult = service.approveLeaveRequest(request.id, 'emp-2', 'manager', 'Approved');
    expect(approveResult.success).toBe(true);

    const cancelResult = service.cancelLeaveRequest(request.id, 'emp-1', 'hr_admin');
    expect(cancelResult.success).toBe(true);
    expect(cancelResult.request?.status).toBe('cancelled');
  });

  it('does not allow manager to view another employee leave detail unless HR or owner', () => {
    const submitResult = service.submitLeaveRequest({
      employeeId: 'emp-3',
      leaveTypeId: 'lt-2',
      fromDate: '2026-07-01',
      toDate: '2026-07-02',
      reason: 'Appointment',
    });

    expect(submitResult.success).toBe(true);
    const request = submitResult.request!;

    expect(service.canViewRequest(request, 'emp-3', 'employee')).toBe(true);
    expect(service.canViewRequest(request, 'emp-1', 'hr_admin')).toBe(true);
    expect(service.canViewRequest(request, 'emp-2', 'manager')).toBe(false);
  });
});
