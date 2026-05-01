import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Auth } from '../../../core/services/auth';
import { LeaveRequestService } from '../leave-request';

function dateRangeValidator(control: AbstractControl): ValidationErrors | null {
  const fromDate = control.get('fromDate')?.value as string;
  const toDate = control.get('toDate')?.value as string;

  if (!fromDate || !toDate) {
    return null;
  }

  if (toDate < fromDate) {
    return { invalidDateRange: true };
  }

  return null;
}

@Component({
  selector: 'app-apply-leave',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './apply-leave.html',
  styleUrl: './apply-leave.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApplyLeave {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  readonly auth = inject(Auth);
  private readonly leaveRequestService = inject(LeaveRequestService);

  readonly currentYear = new Date().getFullYear();
  readonly leaveTypes = computed(() => this.leaveRequestService.getActiveLeaveTypes());
  readonly employees = computed(() => this.leaveRequestService.getActiveEmployees());

  readonly isSubmitting = signal(false);
  readonly submitError = signal('');

  readonly form = this.fb.group(
    {
      leaveTypeId: this.fb.nonNullable.control('', Validators.required),
      fromDate: this.fb.nonNullable.control('', Validators.required),
      toDate: this.fb.nonNullable.control('', Validators.required),
      reason: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(500)]),
      onBehalfOfEmployeeId: this.fb.nonNullable.control(''),
    },
    { validators: [dateRangeValidator] },
  );

  private readonly formValue = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  private readonly formStatus = toSignal(this.form.statusChanges, {
    initialValue: this.form.status,
  });

  readonly selectedLeaveTypeId = computed(() => this.formValue().leaveTypeId || '');

  readonly selectedEmployeeId = computed(() => {
    const currentUser = this.auth.user();
    if (!currentUser) {
      return '';
    }

    if (!this.auth.isHrAdmin()) {
      return currentUser.employeeId;
    }

    return this.formValue().onBehalfOfEmployeeId || currentUser.employeeId;
  });

  readonly workingDays = computed(() => {
    const values = this.formValue();
    if (!values.fromDate || !values.toDate) {
      return 0;
    }

    return this.leaveRequestService.calculateWorkingDays(values.fromDate, values.toDate);
  });

  readonly selectedBalance = computed(() => {
    const leaveTypeId = this.selectedLeaveTypeId();
    const employeeId = this.selectedEmployeeId();

    if (!leaveTypeId || !employeeId) {
      return undefined;
    }

    return this.leaveRequestService.getBalanceForEmployeeLeaveType(
      employeeId,
      leaveTypeId,
      this.currentYear,
    );
  });

  readonly availableDays = computed(() => {
    const balance = this.selectedBalance();
    if (!balance) {
      return null;
    }

    return balance.totalAllocated + balance.carryForward - balance.used;
  });

  readonly balanceError = computed(() => {
    if (!this.selectedLeaveTypeId()) {
      return '';
    }

    if (!this.selectedBalance()) {
      return 'No leave balance record found for this employee and leave type.';
    }

    const available = this.availableDays();
    if (available !== null && this.workingDays() > available) {
      return `Requested ${this.workingDays()} day(s) exceeds available balance of ${available} day(s).`;
    }

    return '';
  });

  readonly isSubmitDisabled = computed(
    () =>
      this.formStatus() !== 'VALID' ||
      !this.selectedLeaveTypeId() ||
      !!this.balanceError() ||
      this.isSubmitting(),
  );

  getEmployeeName(employeeId: string): string {
    return this.leaveRequestService.getEmployeeName(employeeId);
  }

  async submit(): Promise<void> {
    this.submitError.set('');

    if (this.isSubmitDisabled()) {
      this.form.markAllAsTouched();
      return;
    }

    const values = this.form.getRawValue();
    const employeeId = this.selectedEmployeeId();
    if (!employeeId) {
      this.submitError.set('Unable to identify employee for this request.');
      return;
    }

    this.isSubmitting.set(true);
    try {
      const result = this.leaveRequestService.submitLeaveRequest({
        employeeId,
        leaveTypeId: values.leaveTypeId,
        fromDate: values.fromDate,
        toDate: values.toDate,
        reason: values.reason,
      });

      if (!result.success) {
        this.submitError.set(result.error ?? 'Unable to submit leave request.');
        return;
      }

      this.form.reset({
        leaveTypeId: '',
        fromDate: '',
        toDate: '',
        reason: '',
        onBehalfOfEmployeeId: '',
      });

      await this.router.navigateByUrl('/leave-requests/my-leaves');
    } finally {
      this.isSubmitting.set(false);
    }
  }

}
