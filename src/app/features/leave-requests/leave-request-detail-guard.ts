import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { LeaveRequestService } from './leave-request';

export const leaveRequestDetailGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(Auth);
  const router = inject(Router);
  const leaveRequestService = inject(LeaveRequestService);

  const currentUser = auth.user();
  const requestId = route.paramMap.get('id');

  if (!currentUser || !requestId) {
    return true;
  }

  const request = leaveRequestService.getLeaveRequestById(requestId);
  if (!request) {
    return true;
  }

  if (leaveRequestService.canViewRequest(request, currentUser.employeeId, currentUser.role)) {
    return true;
  }

  return router.createUrlTree(['/unauthorized']);
};